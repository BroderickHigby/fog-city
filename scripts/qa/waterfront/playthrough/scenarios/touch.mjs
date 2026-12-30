// Touch play on a phone and a tablet: the same player as the other scenarios, with two thumbs on the
// game's touch sticks and a finger for its buttons (touch.mjs: real touch input from the DevTools
// protocol). The pad is hidden from the game, so it shows its touch layout and touch prompts.
//
//  touch-golden-path-<phone-landscape | phone-portrait>: the first visit by touch: Start race, the race on
//    auto gas with the left stick, the $1,000, the Marina Boulevard pickup, the drive to Fort Point,
//    the fare paid, Find a fare, the Menu.
//  touch-fares-<start>: a fare shift by touch to its card, "Drive free", the Menu, getting out and in.
//  touch-ride-<start>: More > Ride along, then "Take the wheel" by touch and a drive.
//  touch-wall: into a wall: reverse out with the drive stick ("Hold down to reverse"), and the reset a
//    touch player has in place of the R key.
//  touch-layout-<device>: the thumb rules (in the screen and its safe area, 44 px, not covered, no overlap,
//    no cut text) in the start menu, the race, a fare, a card and the Menu, then the device turned.
import { START_RACE, StepFailed, sleep } from '../session.mjs';
import { TouchPlayer } from '../touch.mjs';
import { DEVICES, contextFor } from '../touch-core.mjs';
import { driveFare, firstPay, shiftEnd, shiftEnded } from './fares.mjs';
import { COURSES } from './races.mjs';

const dollars = (cents) => '$' + (cents / 100).toFixed(2);
const PAGE = new URL('../touch.page.js', import.meta.url);
const device = (name) => ({ viewport: DEVICES[name].viewport, context: contextFor(name), page: PAGE });

/** Boot on a device and get the touch player's hands ready. Returns the player. */
async function open(s, name, query) {
  // (PT_TOUCH_QUERY='{"thumbhelp":"0"}': an extra address parameter, to compare a game option)
  // (portrait=1: a phone keeps its upright layout; without it an iPhone held upright is asked to turn sideways,
  // index.html #turn-sideways)
  await s.boot({ ...(/^(phone|android)/.test(name) ? { portrait: '1' } : {}), ...query, ...JSON.parse(process.env.PT_TOUCH_QUERY || '{}') });
  // (a player taps once the loading view is gone: before the city's first frame Ride along and Start race are
  // disabled, and the start menu still moves its buttons)
  for (let t0 = Date.now(); !(await s.eval(() => document.body.classList.contains(window.__fcCurtain ? 'city-shown' : 'city-ready'))); ) {
    if (Date.now() - t0 > 120000) throw new StepFailed('The loading view did not go within 120 s of real time');
    await sleep(250);
  }
  // (then the start menu settles: its help line and buttons still move for a moment, and a tap there lands on
  // the control that moved under it; a player looks first)
  let box = null;
  for (let t0 = Date.now(); Date.now() - t0 < 6000; ) {
    const now = await s.eval(() => [...document.querySelectorAll('#intro button, #intro select')].filter((b) => b.getClientRects().length).map((b) => { const r = b.getBoundingClientRect(); return Math.round(r.x) + ',' + Math.round(r.y); }).join(' '));
    if (now === box) break;
    box = now;
    await sleep(500);
  }
  const v = await s.view();
  const hands = await new TouchPlayer(s, name).start();
  s.hands = hands;
  const coarse = await s.eval(() => matchMedia('(pointer: coarse)').matches);
  if (!coarse) throw new StepFailed('The page does not see a touch screen ((pointer: coarse) is false)');
  return { v, hands };
}
/** Run the scenario body with the touch player's record put in the run's file at the end. */
function withHands(body) {
  return async (s, o) => {
    try { await body(s, o); }
    finally {
      if (s.hands) {
        await s.hands.stop();
        const r = s.hands.report();
        const problems = r.layout.flatMap((l) => l.problems.map((p) => ({ where: l.where, device: l.device, ...p })));
        await s.step('Touch record', async () => ({ device: r.device, taps: r.taps.length, failedTaps: r.taps.filter((t) => t.state !== 'ok' || t.covered),
          missedTaps: r.taps.filter((t) => t.missed).map((t) => ({ selector: t.selector, text: t.text, missed: t.missed, retapAt: t.retapAt ?? null })), resets: r.resets, layoutLooks: r.layout.length, layoutProblems: problems, errors: r.errors,
          clock: (await s.view()).extra.touch }));
      }
    }
  };
}

/** Open the Menu by touch, look at it, and close it by touch. */
async function menuByTouch(s, where) {
  return s.step('Open and close the Menu by touch', async () => {
    await s.hands.tap('#menu');
    await s.until('the Menu to open', (v) => v.menuOpen, { sim: 5, wall: 30 });
    const problems = await s.hands.look(where + ': Menu open');
    // The Menu's own close: the same Menu button (it stays on top of the open panel).
    await s.hands.tap('#menu');
    const v = await s.until('the Menu to close', (v) => !v.menuOpen, { sim: 5, wall: 30 });
    return { layoutProblems: problems.length, mode: v.mode };
  });
}

/** A few steps from the car's door: straight away from it, or along the car where a wall or a parked car stands in that way. */
async function fewSteps(s, { onFoot: door, car }) {
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
  const ways = [[(door.x - car.x) * 3, (door.z - car.z) * 3], [-fx * 6, -fz * 6], [fx * 6, fz * 6]];
  for (const [k, [dx, dz]] of ways.entries()) {
    const to = { x: door.x + dx, z: door.z + dz };
    try {
      return await s.drive('a few steps away', { kind: 'walk', to, within: 1.5 }, (v) => !v.onFoot || Math.hypot(v.onFoot.x - to.x, v.onFoot.z - to.z) < 2, { sim: 12 });
    } catch (error) {
      if (k === ways.length - 1 || error.detail?.timeout !== 'sim') throw error;
    }
  }
}

/** Get out by touch, walk a few steps with the left stick, come back and get in by touch. */
async function outAndIn(s) {
  return s.step('Get out and back in by touch', async () => {
    await s.goal({ kind: 'brake' });
    await s.until('the taxi to stand', (v) => Math.abs(v.car.speed) < .3, { sim: 20 });
    await s.goal({ kind: 'idle' });
    const label = await s.until('a Get out button', (v) => v.extra.touch?.interact, { sim: 10 });
    await s.hands.tap('#touch-interact');
    const out = await s.until('the player to be on foot', (v) => v.onFoot, { sim: 10, wall: 40 });
    const look = await s.hands.look('on foot');
    // (walk 6 m away from the door, then back to the taxi)
    const away = await fewSteps(s, out);
    await s.drive('back to the taxi door', { kind: 'walk', to: { x: out.onFoot.x, z: out.onFoot.z }, within: 1 }, (v) => !v.onFoot || /taxi|get in/i.test(v.extra.touch?.interact ?? ''), { sim: 25 });
    await s.goal({ kind: 'idle' });
    const offer = (await s.view()).extra.touch?.interact;
    await s.hands.tap('#touch-interact');
    const v = await s.until('the player to be in the taxi', (v) => !v.onFoot, { sim: 10, wall: 40 });
    return { outLabel: label.extra.touch.interact, inLabel: offer, walked: Math.round(Math.hypot(away.onFoot?.x - out.onFoot.x, away.onFoot?.z - out.onFoot.z)), onFootLayoutProblems: look.length, mode: v.mode };
  });
}

/** After a lift of the thumbs the sticks must read zero (no stick stays held). */
async function sticksAtRest(s, where) {
  await s.hands.lift();
  await s.goal({ kind: 'idle' });
  const v = await s.pass(1);
  const t = v.extra.touch;
  if (t.steer !== 0 || t.drive !== 0) await s.eval(([where, t]) => window.__pt.finding('touch-stick-held', { where, steer: t.steer, drive: t.drive }), [where, t]);
  return t;
}

// ------------------------------------------------------------------ the first visit by touch
function goldenPath(name) {
  return {
    id: 'touch-golden-path-' + name, task: '#411', title: `First visit by touch (${DEVICES[name].label}): race, $1,000, Marina pickup, Fort Point`,
    query: { opening: '1' }, minutes: 50, ...device(name),
    run: withHands(async (s) => {
      const start = await s.step('Open the game on the phone (first visit)', async () => {
        const { v, hands } = await open(s, name, { opening: '1' });
        if (v.mode !== 'intro') throw new StepFailed(`The game opened in "${v.mode}", not on its start menu`);
        const guide = await s.eval(() => document.querySelector('#intro .touch-guide')?.textContent?.trim() ?? null);
        const problems = await hands.look('start menu');
        return { bootSeconds: s.bootSeconds, guide, layoutProblems: problems.length };
      });
      if (!start.ok) return;

      const grid = await s.step('Tap "Start race"', async () => {
        await s.hands.tap(START_RACE);
        const v = await s.until('the race to leave the menu', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 90 });
        if (v.race.course !== 'opening') throw new StepFailed(`The race is on course "${v.race.course}", not the opening course`);
        await s.hands.look('race grid');
        // No thumb on the screen: the race's auto gas must start the taxi at the green light.
        const go = await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
        const moving = await s.until('the taxi to go on auto gas', (v) => v.car.speed > 3, { sim: 6, fail: (v) => (v.race.phase !== 'racing' ? `the race is "${v.race.phase}"` : null) })
          .catch((error) => { throw new StepFailed('Auto gas did not start: with no thumb on the screen the taxi stands after the green light (' + error.message + ')'); });
        return { greenAfter: +go.t.toFixed(1), autoGasAfter: +(moving.t - go.t).toFixed(1), speed: +moving.car.speed.toFixed(1) };
      });
      if (!grid.ok) return;

      const race = await s.step('Race to Marina Boulevard (auto gas, left stick)', async () => {
        let looked = false;
        const v = await s.drive('the finish line', { kind: 'race' }, (v) => !['racing', 'countdown', 'grid'].includes(v.race.phase),
          { sim: 900, progress: (v) => v.race.s, stall: 75, fail: (v) => { if (!looked && v.race.s > 600) { looked = true; s.hands.look('racing').catch(() => {}); } return null; } });
        const end = await s.until('the race to end', (v) => v.race.phase === 'idle' && v.race.result, { sim: 30 });
        const r = end.race.result;
        return { seconds: +v.race.seconds.toFixed(1), place: r.position, of: r.order.length, respawns: end.race.respawns, reward: r.reward ?? null };
      });
      if (!race.ok) return;

      await s.step('Get $1,000 for the first race', async () => {
        const v = await s.until('the purse on the meter', (v) => v.earnings.cents !== 0, { sim: 15 });
        if (v.earnings.cents !== 100000) throw new StepFailed(`The meter shows ${dollars(v.earnings.cents)} after the first race, not $1,000.00`);
        return { cents: v.earnings.cents };
      });
      const booked = await s.step('Marina Boulevard pickup is booked', async () => {
        const v = await s.until('the pickup', (v) => v.fare.phase === 'pickup' && v.fare.target, { sim: 15 });
        await s.hands.look('fare to pickup');
        return { pickup: v.fare.booking.pickup, drop: v.fare.booking.drop, quote: v.fare.quote };
      });
      if (!booked.ok) return;
      const pickup = await s.step('Pull up at the pickup', async () => {
        const target = s.last.fare.target;
        const v = await s.drive('the rider to get in', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
          (v) => v.fare.phase === 'drop', { sim: 240, progress: (v) => (v.fare.phase === 'pickup' && Math.abs(v.car.speed) < .7 && v.fare.passenger ? 1e9 : v.route.s), stall: 60,
            fail: (v) => (v.fare.phase !== 'pickup' && v.fare.phase !== 'drop' ? `the fare is "${v.fare.phase}"` : null) });
        return { boardedAt: +v.t.toFixed(1) };
      });
      if (!pickup.ok) return;
      const drop = await s.step('Drive to Fort Point', async () => {
        const target = s.last.fare.target;
        let looked = false;
        const v = await s.drive('the drop-off', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
          (v) => v.fare.phase === 'complete', { sim: 1500, progress: (v) => v.route.s, stall: 90,
            fail: (v) => { if (!looked && v.route.s > 1500) { looked = true; s.hands.look('fare with rider').catch(() => {}); } return v.fare.phase !== 'drop' && v.fare.phase !== 'complete' ? `the fare is "${v.fare.phase}"` : null; } });
        return { metres: Math.round(v.route.s) };
      });
      if (!drop.ok) return;
      const trip = s.last.fare.tripId;
      await s.step('Get paid for the fare', async () => {
        const v = await firstPay(s, 100000);
        return { amount: v.receipt.amount, cents: v.earnings.cents };
      });
      await s.step('Tap "Find a fare" for the next one', async () => {
        await s.goal({ kind: 'brake' });
        await s.until('the rider to walk off', (v) => v.fare.phase !== 'drop' && !['boarded', 'exiting', 'alighting'].includes(v.fare.passenger), { sim: 60 });
        await s.goal({ kind: 'idle' });
        // (the loop's results card covers the street until the player chooses: "Race again" or "Keep driving")
        await s.hands.tap('.sticky-card button', { text: 'Keep driving', must: false });
        // (in a shift the next rider comes by themselves some seconds after the pay: then the button would call them off)
        if ((await s.view()).fare.phase !== 'pickup') await s.hands.tap('#hail');
        const v = await s.until('a new booking', (v) => v.fare.phase === 'pickup' && v.fare.tripId !== trip, { sim: 30 });
        return { pickup: v.fare.booking.pickup, drop: v.fare.booking.drop };
      });
      await menuByTouch(s, 'after the first fare');
      await s.step('No stick stays held after the thumbs lift', async () => sticksAtRest(s, 'after the first visit'));
    }),
  };
}

// ------------------------------------------------------------------ a race of the list by touch
function race(course, name = 'android-landscape') {
  const c = COURSES[course];
  return {
    id: 'touch-race-' + course, task: '#475', title: `Race ${c.name} by touch (${DEVICES[name].label}): the race button, the list, the race, the result card, back to the fares`,
    query: { view: c.start }, minutes: 45, ...device(name), page: [PAGE, new URL('./races.page.js', import.meta.url)],
    // (the long races are for a rider on a trainer, not a phone, and a usual run has room for 220 scenarios:
    // starts.spec-node.mjs. Their touch runs play when --scenario names them)
    ...(c.long ? { onRequest: true } : {}),
    run: withHands(async (s) => {
      const RACING = ['grid', 'countdown', 'racing'];
      const opened = await s.step('Open the game and tap Drive', async () => {
        await open(s, name, { view: c.start, raceCars: '20' }); // (a phone's field: race/index.js fieldSizeFor)
        const problems = await s.hands.look('start menu');
        await s.hands.tap('#drive');
        const v = await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
        return { bootSeconds: s.bootSeconds, at: { x: Math.round(v.car.x), z: Math.round(v.car.z) }, layoutProblems: problems.length };
      });
      if (!opened.ok) return;
      const picked = await s.step(`Tap the race button and "${c.name}"`, async () => {
        await s.goal({ kind: 'brake' });
        await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .5, { sim: 15 });
        await s.hands.look('driving');
        await s.goal({ kind: 'idle' }); // (a thumb that comes down beside the list closes it)
        await s.hands.tap('#race-start');
        await s.until('the course list', (v) => v.extra.raceUi?.list, { sim: 5, wall: 30 });
        const problems = await s.hands.look('race list');
        await s.quiet('moved', 15);
        await s.hands.tap('#race-courses button', { text: c.name });
        const v = await s.until('the race to start', (v) => v.race.phase !== 'idle' && v.race.phase !== 'offered', { sim: 10, wall: 60 });
        if (v.race.course !== course) throw new StepFailed(`The race is on "${v.race.course}", not "${course}"`);
        return { layoutProblems: problems.length };
      });
      if (!picked.ok) return;
      const raced = await s.step('Race to the line (auto gas, left stick)', async () => {
        await s.goal({ kind: 'race', launch: true });
        await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300, fail: (v) => (!RACING.includes(v.race.phase) ? `the race went to "${v.race.phase}" before the green light` : null) });
        let looked = false;
        const v = await s.drive('the finish line', { kind: 'race' }, (v) => !RACING.includes(v.race.phase), { sim: 900, progress: (v) => v.race.s, stall: 75,
          fail: (v) => { if (!looked && v.race.s > 400) { looked = true; s.hands.look('racing').catch(() => {}); } return null; } });
        return { seconds: +v.race.seconds.toFixed(1), metres: Math.round(v.race.s), respawns: v.race.respawns, rockets: v.race.rockets };
      });
      if (!raced.ok) return;
      await s.step('The result card, and back to the fares', async () => {
        if (course !== 'north') await s.goal({ kind: 'brake', force: .4 });
        const v = await s.until('the result card', (v) => v.race.phase === 'result' || v.race.phase === 'idle', { sim: course === 'north' ? 200 : 30 });
        if (v.race.phase !== 'result') throw new StepFailed(`The race went to "${v.race.phase}" with no result card`, { race: v.race });
        const r = v.race.result, problems = await s.hands.look('result card');
        await s.hands.tap('#race-back');
        const after = await s.until('the card to close', (v) => v.race.phase === 'idle', { sim: 8 });
        return { place: r?.position, of: r?.order?.length, cents: after.earnings.cents, layoutProblems: problems.length };
      });
      await s.step('No stick stays held after the thumbs lift', async () => sticksAtRest(s, 'after the race'));
    }),
  };
}

// ------------------------------------------------------------------ a fare shift by touch
const FARE_STARTS = { marina: 'Marina Green', 'north-beach': 'Columbus Avenue' };
function fares(start, name) {
  return {
    id: 'touch-fares-' + start, task: '#491', title: `Fare shift by touch from ${name} (iPhone landscape)`, query: { view: start }, minutes: 45, ...device('phone-landscape'),
    run: withHands(async (s) => {
      const opened = await s.step('Open the game and tap Drive', async () => {
        const { v } = await open(s, 'phone-landscape', { view: start });
        if (v.mode === 'intro') await s.hands.tap('#drive');
        const d = await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
        await s.hands.look('driving');
        return { bootSeconds: s.bootSeconds, at: { x: Math.round(d.car.x), z: Math.round(d.car.z) } };
      });
      if (!opened.ok) return;
      let fares = 0, paid = 0;
      for (let n = 1; n <= 6; n++) {
        if (shiftEnded(s.last)) break;
        fares++;
        if (await driveFare(s, n, { ask: () => s.hands.tap('#hail', { must: false }) })) paid++;
        else if (fares - paid >= 2) break;
        const v = await s.view();
        if (shiftEnded(v) || (v.sticky && !v.sticky.shift.on && fares >= 1 && v.sticky.shift.done)) break;
      }
      await s.step('The shift ends with its total: tap "Drive free" on its card', async () => {
        await s.goal({ kind: 'brake' });
        let problems = [];
        const end = await shiftEnd(s, async () => {
          await s.goal({ kind: 'idle' });
          problems = await s.hands.look('shift card');
          await s.hands.tap('.sticky-card button', { text: 'Drive free' });
          return true;
        });
        return { ...end, driven: fares, paid, layoutProblems: problems.length };
      });
      await s.step('Drive on after the shift', async () => {
        const from = (await s.view()).route.s;
        await s.drive('200 m of free driving', { kind: 'route' }, (v) => v.route.s > from + 200 || v.route.s > v.route.length - 30 || v.fare.phase === 'pickup', { sim: 120, progress: (v) => v.route.s, stall: 45 });
      });
      await menuByTouch(s, 'free drive');
      await outAndIn(s);
      await s.step('No stick stays held after the thumbs lift', async () => sticksAtRest(s, 'after the shift'));
    }),
  };
}

// ------------------------------------------------------------------ ride along by touch
const RIDE_STARTS = { ferry: 'Ferry Building' };
function ride(start, name) {
  return {
    id: 'touch-ride-' + start, title: `Ride along by touch from ${name}, then take the wheel (iPhone portrait)`, query: { view: start }, minutes: 25, ...device('phone-portrait'),
    run: withHands(async (s) => {
      const opened = await s.step('Open the game, tap More, then Ride along', async () => {
        const { v } = await open(s, 'phone-portrait', { view: start });
        const taps = [];
        if (v.mode === 'intro') {
          // (Ride along is in the start menu's More list. A player taps what shows, and taps again when a tap did
          // nothing: a tap while the menu still arranges itself can be lost)
          for (let k = 0; k < 6; k++) {
            const at = await s.eval(() => {
              const shown = (id) => { const e = document.querySelector(id); return Boolean(e && e.getClientRects().length && !e.closest('[hidden]')); };
              const i = document.getElementById('intro');
              return { intro: Boolean(i && !i.hidden && getComputedStyle(i).display !== 'none'), tour: shown('#tour'), more: shown('.mc-more-btn') };
            });
            if (!at.intro) break;
            taps.push(at.tour ? 'Ride along' : at.more ? 'More' : 'Options');
            if (at.tour) await s.hands.tap('#tour', { must: false });
            else if (at.more) await s.hands.tap('.mc-more-btn', { must: false });
            else await s.hands.tap('#start-options', { must: false });
            await sleep(1000);
          }
        }
        const d = await s.until('the ride to start', (v) => v.mode === 'tour', { sim: 10, wall: 60 });
        await s.goal({ kind: 'idle' });
        return { at: { x: Math.round(d.car.x), z: Math.round(d.car.z) }, taps };
      });
      if (!opened.ok) return;
      await s.step('Ride for two minutes', async () => {
        const v0 = await s.view();
        const v = await s.until('two minutes of ride along', (v) => v.t > v0.t + 120, { sim: 150, fail: (v) => (v.mode !== 'tour' ? `the ride ended by itself (mode ${v.mode})` : null) });
        await s.hands.look('ride along');
        return { metres: Math.round(Math.hypot(v.car.x - v0.car.x, v.car.z - v0.car.z)), take: await s.eval(() => { const b = document.getElementById('sticky-take'); return b && !b.hidden ? b.textContent.trim() : null; }) };
      });
      await s.step('Tap "Take the wheel" and drive', async () => {
        await s.hands.tap('#sticky-take');
        const v1 = await s.until('the player to drive', (v) => v.mode === 'driver', { sim: 10, wall: 40 });
        const from = v1.route.s;
        await s.drive('200 m by touch', { kind: 'route' }, (v) => Math.abs(v.route.s - from) > 200 || v.fare.phase === 'complete', { sim: 120, progress: (v) => v.route.s, stall: 45 });
        await s.hands.look('driving after ride along');
      });
      await s.step('No stick stays held after the thumbs lift', async () => sticksAtRest(s, 'after ride along'));
    }),
  };
}

// ------------------------------------------------------------------ a wall: reverse, and the reset by touch
/** One point of a push's track: seconds since `v0`, where, how fast, hits, on the ground, and the drive stick. */
const sample = (v, v0) => ({ t: +(v.t - v0.t).toFixed(1), x: +v.car.x.toFixed(1), z: +v.car.z.toFixed(1), speed: +v.car.speed.toFixed(1), heading: +v.car.heading.toFixed(2),
  hits: (v.car.hits ?? 0) - (v0.car.hits ?? 0), bumps: (v.car.personBumps ?? 0) - (v0.car.personBumps ?? 0), grounded: v.car.grounded, drive: v.extra.touch?.drive ?? null, steer: v.extra.touch?.steer ?? null });
/** At most `n` points of a track, spread over it (the last one kept). */
const thin = (track, n = 12) => (track.length <= n ? track : track.filter((_, k) => k % Math.ceil(track.length / n) === 0 || k === track.length - 1));

function wall() {
  return {
    id: 'touch-wall', title: 'Into a wall by touch: reverse out with the drive stick, and reset without an R key (iPhone landscape)', query: { view: 'ferry' }, minutes: 20, ...device('phone-landscape'),
    run: withHands(async (s) => {
      const opened = await s.step('Open the game and tap Drive', async () => {
        const { v } = await open(s, 'phone-landscape', { view: 'ferry' });
        if (v.mode === 'intro') await s.hands.tap('#drive');
        const d = await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
        return { at: { x: Math.round(d.car.x), z: Math.round(d.car.z), heading: +d.car.heading.toFixed(2) } };
      });
      if (!opened.ok) return;
      // The cab is put on the plaza west of The Embarcadero, at the clock tower (origin 0, 0), with its nose to the
      // barrier of the streetcar tracks (a test hook for the place; the drive into it is the player's). Every move
      // is straight, the stick up or down with no steering. (Before, the bot's own driver drove at the building:
      // it steers round what stands in front, and in two CI runs of six, Dec 19 and 20, the push that followed
      // found no wall to be stuck at for 20 s.)
      const hit = await s.step('Drive into the barrier at the streetcar tracks', async () => {
        const v0 = await s.view();
        const placed = await s.eval(() => window.__waterfront.placeCar?.(-60, 0, Math.PI / 2) ?? null);
        await s.quiet('moved', 3);
        await s.pass(1);
        const from = await s.view();
        // (at a walking pace, 9 mph: a hard hit takes the barrier away, and the next try drove on to the building 40 m behind it, at 45 mph)
        await s.eval(() => { window.__pt.goals.creep = (i) => ({ throttle: Math.abs(i.car?.speed ?? 0) < 4 ? .5 : 0, brake: 0, steer: 0 }); });
        await s.goal({ kind: 'creep' });
        const track = [];
        const v = await s.until('the taxi to stop at the barrier', (v) => v.t - from.t > 1.5 && Math.abs(v.car.speed) < .3, { sim: 12, every: 150, fail: (v) => (track.push(sample(v, from)), null) })
          .catch(() => s.view());
        await s.goal({ kind: 'brake' });
        const rolled = Math.hypot(v.car.x - from.car.x, v.car.z - from.car.z);
        const out = { placed, from: { x: Math.round(v0.car.x), z: Math.round(v0.car.z) }, at: { x: +v.car.x.toFixed(1), z: +v.car.z.toFixed(1), heading: +v.car.heading.toFixed(2) }, rolled: +rolled.toFixed(1), hits: (v.car.hits ?? 0) - (from.car.hits ?? 0) };
        if (!placed) throw new StepFailed('The test hook could not put the cab on the plaza at the clock tower', out);
        if (Math.abs(v.car.speed) >= .3 || rolled > 8) throw new StepFailed(`No barrier in front of the cab: it rolled ${out.rolled} m`, { ...out, track: thin(track) });
        return out;
      });
      if (!hit.ok) return;
      await s.step('Hold the drive stick down to reverse', async () => {
        await s.goal({ kind: 'idle' });
        await s.pass(1);
        const v0 = await s.view();
        const hint = v0.extra.touch?.resetHint;
        // (a stick pulled full down, held, as "Hold down to reverse" says: the bot's input with reverse)
        await s.eval(() => { window.__pt.goals.reverse = () => ({ throttle: 0, brake: 0, reverse: 1, steer: 0 }); });
        await s.goal({ kind: 'reverse' });
        const v = await s.until('the taxi to back away 4 m', (v) => Math.hypot(v.car.x - v0.car.x, v.car.z - v0.car.z) > 4, { sim: 10 });
        await s.goal({ kind: 'brake' });
        await s.until('the taxi to stand', (v) => Math.abs(v.car.speed) < .3, { sim: 5 });
        return { hintBefore: hint, backed: +Math.hypot(v.car.x - v0.car.x, v.car.z - v0.car.z).toFixed(1), speed: +v.car.speed.toFixed(1), seconds: +(v.t - v0.t).toFixed(1) };
      });
      await s.step('Stuck at the wall: the reset a touch player has', async () => {
        await s.goal({ kind: 'idle' });
        await s.eval(() => { window.__pt.goals.push = () => ({ throttle: 1, brake: 0, steer: 0 }); });
        const v0 = await s.view();
        const track = [];
        // (back up to the barrier at a crawl, then the gas held into it: the game's reset prompt shows, and a touch
        // player taps what it offers. A cab that reaches the barrier at speed can bounce off it, and a cab that
        // moves 1 m every 3 s is not stuck: reset-hint.mjs)
        await s.goal({ kind: 'creep' });
        await s.until('the taxi at the barrier again', (v) => v.t - v0.t > 1 && Math.abs(v.car.speed) < .3, { sim: 25, every: 150, fail: (v) => (track.push(sample(v, v0)), null) }).catch(() => null);
        await s.goal({ kind: 'push' });
        const shown = await s.until('the reset prompt', (v) => v.extra.touch?.resetHint, { sim: 20, every: 150, fail: (v) => (track.push(sample(v, v0)), null) }).catch(() => null);
        await s.goal({ kind: 'idle' });
        if (!shown) {
          // (the look: where the push took the cab, what it touched, and what the thumb held: a cloud run's log is all there is)
          const end = await s.view();
          const near = await s.eval(([x, z]) => {
            const w = window.__waterfront, n = w.vehiclesNear?.(x, z, 30), i = w.info?.();
            const at = (o) => [Math.round(o.x), Math.round(o.z)];
            return { lastContact: i?.lastContact ? { key: i.lastContact.key, x: +i.lastContact.x.toFixed(1), z: +i.lastContact.z.toFixed(1), ticksAgo: i.simTick - i.lastContact.tick } : null,
              streetcars: (n?.streetcars ?? []).filter((c) => Math.hypot(c.x - x, c.z - z) < 30).map(at), traffic: (n?.traffic ?? []).map(at) };
          }, [end.car.x, end.car.z]);
          throw new StepFailed('Gas held into the wall for 20 s: the game showed no reset prompt', { barrier: hit.at, from: sample(v0, v0), end: sample(end, v0), ...near, track: thin(track) });
        }
        const button = await s.eval(() => { const b = document.querySelector('#reset-hint button'); return b && !b.hidden; });
        if (!button) throw new StepFailed(`The reset prompt shows "${shown.extra.touch.resetHint}" with no Reset button to tap`);
        await s.hands.tap('#reset-hint button');
        const v = await s.until('the taxi to be put back', (v) => Math.hypot(v.car.x - shown.car.x, v.car.z - shown.car.z) > 3, { sim: 8, wall: 30 });
        return { prompt: shown.extra.touch.resetHint, after: +(shown.t - v0.t).toFixed(1), pushedTo: { x: +shown.car.x.toFixed(1), z: +shown.car.z.toFixed(1) }, movedTo: { x: Math.round(v.car.x), z: Math.round(v.car.z) } };
      });
      await s.step('Return to route from the Menu by touch', async () => {
        await s.hands.tap('#menu');
        await s.until('the Menu to open', (v) => v.menuOpen, { sim: 5, wall: 30 });
        const v0 = await s.view();
        await s.hands.openMore();
        await s.hands.tap('#recover');
        const v = await s.until('the Menu to close', (v) => !v.menuOpen, { sim: 5, wall: 30 }).catch(() => s.view());
        if (v.menuOpen) await s.hands.tap('#menu', { must: false });
        return { moved: +Math.hypot(v.car.x - v0.car.x, v.car.z - v0.car.z).toFixed(1), menuClosed: !v.menuOpen };
      });
    }),
  };
}

// ------------------------------------------------------------------ the thumb rules on each device
function layout(name) {
  const turned = { 'phone-landscape': 'phone-portrait', 'phone-portrait': 'phone-landscape', 'ipad-landscape': 'ipad-portrait', 'ipad-portrait': 'ipad-landscape',
    'android-landscape': 'android-portrait', 'android-low-landscape': 'android-portrait', 'android-portrait': 'android-landscape' }[name];
  return {
    id: 'touch-layout-' + name, task: '#489', title: `Thumb rules on ${DEVICES[name].label}: menu, race, fare, card, Menu, turned`, query: { opening: '1' }, minutes: 30, ...device(name),
    run: withHands(async (s) => {
      const opened = await s.step('Start menu', async () => {
        await open(s, name, { opening: '1' });
        const a = await s.hands.look('start menu');
        // (the start menu's Options panel and its More list)
        let b = [], c = [];
        if ((await s.hands.tap('#start-options', { must: false })).state === 'ok') {
          b = await s.hands.look('start menu options');
          if ((await s.hands.tap('.mc-more-btn', { must: false })).state === 'ok') {
            c = await s.hands.look('start menu more');
            await s.hands.tap('.mc-more-head button', { must: false });
          }
          await s.hands.tap('button', { text: 'Back to grid', must: false });
        }
        return { problems: a.length + b.length + c.length };
      });
      if (!opened.ok) return;
      await s.step('Race grid and racing', async () => {
        await s.hands.tap(START_RACE);
        await s.until('the race', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 90 });
        const a = await s.hands.look('race grid');
        await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
        await s.drive('400 m of the race', { kind: 'race' }, (v) => v.race.s > 400 || v.race.phase !== 'racing', { sim: 90, progress: (v) => v.race.s, stall: 45 });
        const b = await s.hands.look('racing');
        return { problems: a.length + b.length };
      });
      await s.step('Menu during the race', async () => {
        await s.hands.tap('#menu');
        await s.until('the Menu', (v) => v.menuOpen, { sim: 5, wall: 30 });
        const a = await s.hands.look('Menu (race)');
        await s.hands.tap('#menu');
        await s.until('the Menu to close', (v) => !v.menuOpen, { sim: 5, wall: 30 });
        return { problems: a.length };
      });
      await s.step(`Turn the device (${DEVICES[turned].label})`, async () => {
        await s.hands.rotate(turned);
        await s.pass(2);
        const a = await s.hands.look('racing, turned');
        // (the distance before: s.last is the view the test reads, so it cannot be the start)
        const from = (await s.view()).race.s;
        await s.drive('200 m more', { kind: 'race' }, (v) => v.race.s > from + 200 || v.race.phase !== 'racing', { sim: 60, progress: (v) => v.race.s, stall: 45 });
        await s.hands.tap('#menu');
        await s.until('the Menu', (v) => v.menuOpen, { sim: 5, wall: 30 });
        const b = await s.hands.look('Menu, turned');
        await s.hands.tap('#menu');
        await s.hands.rotate(name);
        await s.pass(2);
        const c = await s.hands.look('racing, turned back');
        return { problems: a.length + b.length + c.length };
      });
      const openMenu = async () => { if (!(await s.view()).menuOpen) { await s.hands.tap('#menu'); await s.until('the Menu', (v) => v.menuOpen, { sim: 5, wall: 30 }); } };
      await s.step('The list of races opens, and a phone player gets out of it again without a race', async () => {
        // ("Restart drive", in the Menu's "More" fold, is the only way out of a race)
        await openMenu();
        if ((await s.view()).race.phase !== 'idle') {
          await s.quiet('moved', 6);
          await s.hands.openMore();
          await s.hands.tap('#restart');
          await s.until('no race', (v) => v.race.phase === 'idle', { sim: 20, wall: 90 }); // (its other cars drive on for 8 s)
          await s.pass(1);
        }
        if ((await s.view()).menuOpen) await s.hands.tap('#menu', { must: false });
        await s.goal({ kind: 'brake' });
        await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .5, { sim: 15 });
        await s.goal({ kind: 'idle' });
        const listed = () => s.eval(() => { const list = document.getElementById('race-courses'); return Boolean(list && !list.hidden); });
        // (for a minute after the first race ended early the button says "Race again" and starts that race: sticky/presidio-run.mjs AGAIN_S)
        for (let k = 0; k < 40 && await s.eval(() => /again/i.test(document.getElementById('race-start')?.textContent ?? '')); k++) await s.pass(2);
        // (a shift can book its rider at once, and a booked rider keeps the race button off: on an upright phone it is then not on
        // the screen at all. A player cancels the rider in the Menu; the next one comes 6 s later, so the race button comes right away)
        // (it hides too while the last race's card fades: so the tap waits for the button, and a rider goes each time one is booked)
        const button = () => s.eval(() => { const b = document.getElementById('race-start'); return Boolean(b && !b.hidden && !b.disabled && b.getClientRects().length); });
        for (const end = (await s.view()).t + 40; !(await button());) {
          const v = await s.view();
          if (v.t > end) throw new StepFailed('No race button came in 40 s', { fare: v.fare.phase, race: v.race.phase });
          if (!['pickup', 'drop'].includes(v.fare.phase)) { await s.pass(.2); continue; }
          await s.quiet('fare-ended-unpaid', 5);
          await openMenu();
          await s.hands.tap('#fare');
          if ((await s.view()).menuOpen) await s.hands.tap('#menu', { must: false });
          await s.pass(.3);
        }
        await s.hands.tap('#race-start');
        await s.pass(.5);
        if (!(await listed())) throw new StepFailed('A tap on the race button opened no list of races');
        const problems = await s.hands.look('list of races');
        // (a phone has no Esc key: a button of the list that says so, or a tap on the street beside it)
        const closers = await s.eval(() => [...document.querySelectorAll('#race-courses button')].filter((b) => /^(close|back|×|✕|‹ back)$/i.test((b.getAttribute('aria-label') ?? b.textContent).trim())).length);
        const how = closers ? 'button' : 'beside';
        if (closers) await s.eval(() => { [...document.querySelectorAll('#race-courses button')].find((b) => /^(close|back|×|✕|‹ back)$/i.test((b.getAttribute('aria-label') ?? b.textContent).trim())).dataset.ptClose = '1'; });
        const at = closers ? await s.hands.tap('#race-courses button[data-pt-close]') : await s.hands.tapBeside('#race-courses');
        await s.pass(.5);
        const open = await listed(), race = (await s.view()).race.phase;
        if (open || race !== 'idle') throw new StepFailed(open ? 'The list of races stays open: it has no button to close it, and a tap beside it does nothing. A phone player can only start a race' : `The list of races closed with a race: "${race}"`, { how, at });
        return { how, problems: problems.length };
      });
      await s.step('A fare and its card on the same device', async () => {
        await openMenu();
        await s.hands.tap('#fare');
        if ((await s.view()).menuOpen) await s.hands.tap('#menu', { must: false });
        const v = await s.until('a fare', (v) => v.fare.phase === 'pickup' || v.fare.phase === 'drop', { sim: 60, wall: 180 });
        const a = await s.hands.look('fare');
        return { fare: v.fare.phase, problems: a.length };
      });
    }),
  };
}

// (the device, the touch boot and the touch record: the Presidio run by touch, presidio-run.mjs, uses them too)
export { device as touchDevice, open as openByTouch, withHands };
export const scenarios = [
  goldenPath('phone-landscape'), goldenPath('phone-portrait'), goldenPath('android-landscape'),
  ...Object.entries(FARE_STARTS).map(([k, n]) => fares(k, n)),
  ...Object.entries(RIDE_STARTS).map(([k, n]) => ride(k, n)),
  wall(),
  ...['phone-landscape', 'phone-portrait', 'ipad-landscape', 'ipad-portrait', 'android-landscape', 'android-low-landscape', 'android-portrait'].map(layout),
  ...Object.keys(COURSES).map((course) => race(course)),
];
