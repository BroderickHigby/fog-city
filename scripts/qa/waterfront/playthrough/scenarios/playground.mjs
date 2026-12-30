// The playground (L) and the stunt sites, played as a player plays them: open the map with L, pick a thing to
// do in its list, "Jump there", stop at the marker, press Y on its card, hold the brake in the 3, 2, 1, then
// drive. Each jump is made flat out (the skill's own top speed) and too slow; each result card is read, the
// best kept is read again after a reload with the same storage, and the playground is tried during and after
// a fare. The ramp trucks are started from the start menu (?view=stunt-lot | stunt-beach, the menu's own
// choice) and jumped flat out, at a middle speed and too slow; a car on its roof must come back on its wheels.
import { StepFailed } from '../session.mjs';
import { askRider, driveFare, receiptOf } from './fares.mjs';
import { HAND } from '../bot-core.mjs';

const page = new URL('../playground.page.js', import.meta.url);
const viewport = { width: 1024, height: 640 }; // (the map's side list needs the room)
const STORE_KEY = 'fog-city-playground.v1';
// Flat out for each skill (m/s): what a player of that skill holds on a straight run at a crest.
const FLAT_OUT = { novice: 24, average: 36, expert: 60 };
const TOO_SLOW = 7;
// A player who goes flat out at a crest holds the kickdown too (Shift, or A on a pad: the cab's full pull up a
// hill): the average and the expert do, a novice does not know it. ("No air. Hit the crest faster." on Vallejo St
// was the average bot at 24.9 m/s without it.)
export const kicksDown = (top) => top >= 30;

const pg = (v) => v.extra?.pg ?? {};
const round = (n, d = 1) => (Number.isFinite(n) ? +n.toFixed(d) : n);

/** Press Drive on the start menu and wait for the drive. */
async function drive(s, query, storage = null) {
  const v = await s.boot(query, { storage });
  if (v.mode === 'intro') await s.click('#drive');
  const d = await s.until('the drive to start', (v) => v.mode === 'driver' && pg(v).hooked, { sim: 10, wall: 90 });
  return { bootSeconds: s.bootSeconds, at: { x: Math.round(d.car.x), z: Math.round(d.car.z) } };
}

/**
 * Pick a thing in the map's list as a player does: what is near the car stands in sight, the rest is in the folded
 * list of all places, which a press on its line opens.
 */
export async function pickOnMap(s, id) {
  const row = `.item[data-id="${id}"]`;
  if (await s.click(`#pg-map ${row}`, { must: false })) return;
  await s.click(`#pg-map details:not([open]):has(${row}) > summary`);
  await s.click(`#pg-map details ${row}`);
}

/** How long (s of the real clock) a robot waits for the picture over a jump. */
const HOP_WALL_S = 240;
/** L, the thing in the map's list, "Jump there". Returns where the cab stands. */
export async function jumpThere(s, id) {
  await s.goal({ kind: 'brake' });
  await s.until('the cab to stand', (v) => Math.abs(v.car.speed) < 1, { sim: 20 });
  if (!pg(s.last).mapOpen) await s.key('l');
  await s.until('the map (L)', (v) => pg(v).mapOpen && pg(v).mapItems > 0, { sim: 5, wall: 30 });
  await pickOnMap(s, id);
  await s.until('the waypoint', (v) => pg(v).waypoint?.id === id && pg(v).selection, { sim: 5, wall: 30 });
  const before = s.last.car;
  await s.quiet('moved', 5);
  await s.click('#pg-map .sel button.jump');
  // (a picture covers the game until the streets there are built, 53 s at most: playground/hop.mjs. The brakes hold for as long. It counts
  // the time of the frames, .1 s each: a slow machine draws one in a second or two while a new part of the city is built)
  await s.until('the cab at the start', (v) => !pg(v).mapOpen && Math.hypot(v.car.x - before.x, v.car.z - before.z) > 1, { sim: 60, wall: HOP_WALL_S,
    fail: (v) => (pg(v).toast && /first|No clear/i.test(pg(v).toast) ? `"Jump there" was refused: ${pg(v).toast}` : null) });
  return s.until('the picture over the jump to go', (v) => !pg(v).hopping, { sim: 60, wall: HOP_WALL_S });
}

/** How long (s) the marker's line may wait for what goes before it. After a player's first big jump that is two new ranks, a feat and
 *  the offer of a mission, 25 s together, and somebody may talk after that. */
const LINE_WAITS = 45;
/** The marker's line stands on the screen: now its keys are its own. */
const lineUp = async (s) => {
  try { return await s.until('the line at the marker', (v) => pg(v).phase === 'intro' && pg(v).offered, { sim: LINE_WAITS, wall: 150 }); } catch (error) {
    // (what it waits for: somebody who talks, another card)
    if (error instanceof StepFailed && pg(s.last).phase === 'intro') throw new StepFailed(`The marker's line waits for more than ${LINE_WAITS} s`, { front: await s.eval(() => ({ ...globalThis.__fogLoops?.info?.().hud, caption: document.getElementById('race-caption')?.hidden === false ? document.getElementById('race-caption').innerText : null, race: document.getElementById('race-card')?.hidden === false })) });
    throw error;
  }
};

/** Whoever stands at a marker and wants a rider puts its line away first (X on the keys): while it stands, the controller's X is its own. */
const putAway = async (s) => {
  await s.until('the marker', (v) => pg(v).phase === 'intro', { sim: 4, wall: 20 }).catch(() => null);
  if (pg(s.last).phase !== 'intro') return;
  for (let press = 1; ; press++) {
    await lineUp(s);
    await s.key('x');
    try { await s.until('the line to go (X)', (v) => pg(v).phase === 'free', { sim: 5, wall: 20 }); return; } catch (error) {
      // (news can come before the line in the moment of the press: the key is not the line's then, and a player presses again)
      if (!(error instanceof StepFailed) || press === 3 || pg(s.last).offered) throw error;
    }
  }
};

/** The thing's own start, read from the playground's list (for the line the bot drives). */
const TRUCK_JUMPS = new Set(['jump-stunt-lot', 'jump-stunt-beach']); // (the ramp trucks: list() does not say so)
const challenge = async (s, id) => {
  const c = await s.eval((id) => globalThis.__fogPlayground.list().find((c) => c.id === id), id);
  return c && { ...c, truck: TRUCK_JUMPS.has(id) };
};

/** Points every 2 m along a polyline (the bot's `points` goal looks for the nearest point, not segment). */
export function dense(points, step = 2) {
  const out = [points[0]];
  for (let k = 1; k < points.length; k++) {
    const [ax, az] = points[k - 1], [bx, bz] = points[k], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let j = 1; j <= n; j++) out.push([ax + (bx - ax) * j / n, az + (bz - az) * j / n]);
  }
  return out;
}

/** A straight line from the start through the crest and on 150 m: the jump's run. */
function jumpLine(c) {
  const fx = Math.sin(c.start.heading), fz = -Math.cos(c.start.heading);
  return dense([[c.start.x, c.start.z], [c.crest.x, c.crest.z], [c.crest.x + fx * 150, c.crest.z + fz * 150]]);
}

/** The card is there: press Y, hold the brake through the count, drive the line at `top`, and read the result. */
async function runJump(s, c, top, { from = 'card' } = {}) {
  if (from === 'card') {
    s.cardWait = undefined;
    try {
    await s.until('the jump\'s card', (v) => pg(v).phase === 'intro' && pg(v).id === c.id, { sim: 8,
      fail: (v) => (pg(v).phase === 'free' && Math.abs(v.car.speed) < .3 && v.t > (s.cardWait ??= v.t) + 6 ? `no card at the marker (the cab stands ${round(Math.hypot(v.car.x - c.start.x, v.car.z - c.start.z))} m from it, fare "${v.fare.phase}")` : null) });
    } finally { s.cardWait = undefined; }
    // (a player who came for this jump presses Y before its line is up, while somebody still talks: that is no story, issue 573)
    if (!pg(s.last).offered) {
      await s.key('y'); await s.pass(.5);
      const live = await s.eval(() => globalThis.__fogMissions?.live?.() ?? null);
      if (live) throw new StepFailed(`Key Y at the marker, before its line was up, began the mission "${live}"`);
    }
    if (pg(s.last).phase === 'intro') await lineUp(s);
  }
  await s.goal({ kind: 'brake' });
  await s.quiet('moved', 5); // (the game puts the car on the start line: not a finding)
  if (['intro', 'result'].includes(pg(s.last).phase)) await s.key('y');
  await s.until('the count', (v) => ['count', 'run'].includes(pg(v).phase) && pg(v).id === c.id, { sim: 3, wall: 20 });
  const placed = s.last.car;
  await s.until('GO', (v) => pg(v).phase === 'run', { sim: 6 });
  await s.goal({ kind: 'points', points: jumpLine(c), top, kickdown: kicksDown(top) });
  let topSpeed = 0, maxAir = 0, rolled = null;
  const airs = []; // (each time off the ground: where along the line from the crest, how fast, how long)
  const fx = Math.sin(c.start.heading), fz = -Math.cos(c.start.heading);
  const v = await s.until('the result card', (v) => pg(v).phase === 'result', { sim: 45, every: 100,
    fail: (v) => {
      topSpeed = Math.max(topSpeed, v.car.speed); maxAir = Math.max(maxAir, pg(v).car.airTicks ?? 0);
      if (pg(v).tumble && !rolled) rolled = { x: round(v.car.x), z: round(v.car.z), t: v.t };
      const air = pg(v).car.airTicks ?? 0, along = round((v.car.x - c.crest.x) * fx + (v.car.z - c.crest.z) * fz);
      const lastAir = airs.at(-1);
      if (air > 0 && (!lastAir || lastAir.done)) airs.push({ along, speed: round(v.car.speed), ticks: air, done: false });
      else if (air > 0) lastAir.ticks = Math.max(lastAir.ticks, air);
      else if (lastAir && !lastAir.done) { lastAir.done = true; lastAir.landAlong = along; }
      return null;
    } });
  await s.goal({ kind: 'brake' });
  const last = pg(v).last;
  const out = { top, placedAt: { x: round(placed.x), z: round(placed.z) }, topSpeed: round(topSpeed), maxAirTicks: maxAir, result: last.failed ? 'failed' : 'done',
    reason: last.failed ?? null, airs: airs.map(({ done, ...a }) => a), score: last.score ?? null, medal: last.medal ?? null, dist: round(last.dist), air: round(last.air, 2), isNew: last.isNew ?? null, best: last.best ?? null, card: pg(v).card };
  out.after = await settle(s, rolled);
  return out;
}

/**
 * After a landing: stand for a moment. A car on its roof must come back on its wheels by itself; if it has
 * not in 15 s, R as a player presses it. Then the car must drive 25 m.
 */
async function settle(s, rolled) {
  await s.pass(3);
  let v = s.last, after = { rolled: Boolean(rolled || pg(v).tumble), pressedR: false };
  if (pg(v).tumble) {
    v = await s.until('the car back on its wheels', (v) => !pg(v).tumble, { sim: 15 }).catch(() => null);
    if (!v) { after.pressedR = true; await s.quiet('moved', 4); await s.key('r'); v = await s.until('the car back on its wheels after R', (v) => !pg(v).tumble, { sim: 10 }); }
  }
  after.at = { x: round(s.last.car.x), z: round(s.last.car.z), y: round(s.last.car.y) };
  after.water = s.last.waterCrash && s.last.waterCrash !== 'driving' ? s.last.waterCrash : null;
  return after;
}

/** Drive 25 m on from where the car stands, in the way it faces: the car is free. */
async function driveOn(s, metres = 25) {
  const c = s.last.car, fx = Math.sin(c.heading), fz = -Math.cos(c.heading);
  await s.drive(`${metres} m on`, { kind: 'points', points: dense([[c.x, c.z], [c.x + fx * 200, c.z + fz * 200]]), top: 8 },
    (v) => Math.hypot(v.car.x - c.x, v.car.z - c.z) > metres, { sim: 45, stall: 30, progress: (v) => Math.hypot(v.car.x - c.x, v.car.z - c.z) });
  await s.goal({ kind: 'brake' });
}

const JUMPS = ['jump-stunt-lot', 'jump-stunt-beach', 'jump-green', 'jump-vallejo', 'jump-greenwich', 'jump-chestnut', 'jump-jones', 'jump-taylor', 'jump-steiner', 'jump-pierce'];

const jumps = {
  id: 'playground-jumps',
  title: 'Playground: every stunt jump from the L map, flat out and too slow; bests kept after a reload',
  query: { view: 'crissy' },
  minutes: 60, viewport, page,
  async run(s) {
    const open = await s.step('Open the game and press Drive', () => drive(s, jumps.query));
    if (!open.ok) return;
    await s.step('Press L: the map lists every thing to do', async () => {
      await s.key('l');
      const v = await s.until('the map (L)', (v) => pg(v).mapOpen && pg(v).mapItems > 0, { sim: 5, wall: 30 });
      const tally = await s.eval(() => document.querySelector('#pg-map .tally')?.textContent ?? null);
      const listed = await s.eval(() => [...document.querySelectorAll('#pg-map .item[data-id]')].map((e) => e.dataset.id));
      const missing = JUMPS.filter((id) => !listed.includes(id));
      if (missing.length) throw new StepFailed(`The map does not list ${missing.join(', ')}`);
      await s.key('l');
      await s.until('the map to close', (v) => !pg(v).mapOpen, { sim: 5, wall: 30 });
      return { items: pg(v).mapItems, tally };
    });
    const flat = FLAT_OUT[s.o.skill] ?? FLAT_OUT.average;
    const done = [];
    for (const id of JUMPS) {
      const c = await challenge(s, id);
      if (!c) { await s.step(`${id}: in the playground`, () => { throw new StepFailed(`${id} is not in the playground`); }); continue; }
      const travel = await s.step(`${c.name}: Jump there from the map`, async () => {
        const v = await jumpThere(s, id);
        await s.pass(2);
        const w = s.last;
        const off = Math.hypot(w.car.x - c.start.x, w.car.z - c.start.z);
        if (w.waterCrash && w.waterCrash !== 'driving') throw new StepFailed(`"Jump there" put the cab in the water at ${round(w.car.x)}, ${round(w.car.z)}`);
        if (!w.car.grounded) throw new StepFailed(`"Jump there" left the cab off the ground 2 s later at ${round(w.car.x)}, ${round(w.car.z)}, y ${round(w.car.y)}`);
        if (off > 8) throw new StepFailed(`"Jump there" put the cab ${round(off)} m from the jump's start`);
        return { at: { x: round(v.car.x), z: round(v.car.z), y: round(w.car.y) }, fromStart: round(off) };
      });
      if (!travel.ok) continue;
      const runs = { id, scored: false };
      done.push(runs);
      const best = await s.step(`${c.name}: flat out (${flat} m/s), par ${c.par} m`, async () => {
        const r = await runJump(s, c, flat);
        if (r.result === 'failed') throw new StepFailed(`Flat out got no score: "${r.reason}"`, r);
        runs.scored = true;
        return r;
      });
      const slow = await s.step(`${c.name}: Retry (Y) too slow (${TOO_SLOW} m/s): no score`, async () => {
        if (pg(s.last).phase !== 'result') throw new StepFailed(`No result card to retry from (playground "${pg(s.last).phase}")`);
        const r = await runJump(s, c, TOO_SLOW, { from: 'result' });
        if (r.result === 'done') runs.scored = true;
        // (a ramp truck throws the cab at any speed: there too slow must score less than flat out)
        if (c.truck ? r.result === 'done' && best.ok && r.score >= (best.result?.score ?? 0) : r.result !== 'failed')
          throw new StepFailed(`A run at ${TOO_SLOW} m/s scored ${r.score} (${r.dist} m): too slow should get ${c.truck ? 'less than flat out' : 'no air'}`, r);
        return r;
      });
      void slow;
      const byPad = done.length % 2 === 1; // (one after the other, so that both ways are pressed)
      await s.step(`${c.name}: Drive on (${byPad ? 'pad B' : 'X'}), the car drives`, async () => {
        if (pg(s.last).phase === 'result') { if (byPad) await s.tap(HAND.close, 8); else await s.key('x'); }
        await s.until('the card to close', (v) => pg(v).phase === 'free', { sim: 5, wall: 20 });
        await driveOn(s, 10);
      });
    }
    await s.step('The map shows the bests', async () => {
      await s.key('l');
      await s.until('the map (L)', (v) => pg(v).mapOpen, { sim: 5, wall: 30 });
      const shown = await s.eval(() => Object.fromEntries([...document.querySelectorAll('#pg-map .item[data-id]')].map((e) => [e.dataset.id, e.querySelector('.s')?.textContent ?? null])));
      const bests = pg(s.last).bests ?? {};
      await s.key('l');
      const wrong = Object.entries(bests).filter(([id, b]) => shown[id] !== String(b.score)).map(([id, b]) => `${id}: map ${shown[id]}, best ${b.score}`);
      if (wrong.length) throw new StepFailed(`The map's list shows old scores: ${wrong.join('; ')}`, { shown, bests });
      return { bests: Object.keys(bests).length };
    });
    await s.step('Reload with the same storage: the bests are kept, and no failed run is kept', async () => {
      const stored = await s.eval((k) => localStorage.getItem(k), STORE_KEY);
      const before = pg(s.last).bests ?? {};
      // (a new tab with this browser's storage: the game as a player finds it the next day)
      await s.context.close().catch(() => {});
      await drive(s, jumps.query, stored ? { [STORE_KEY]: stored } : null);
      return { stored: Boolean(stored), before: Object.keys(before).length, ...await (async () => {
        const after = pg(s.last).bests ?? {};
        const lost = Object.keys(before).filter((id) => after[id]?.score !== before[id].score);
        if (lost.length) throw new StepFailed(`After a reload the bests of ${lost.join(', ')} are gone or changed`, { before, after });
        const failedOnly = done.filter((d) => !d.scored).map((d) => d.id).filter((id) => after[id]);
        if (failedOnly.length) throw new StepFailed(`A failed run left a best for ${failedOnly.join(', ')}`);
        return { after: Object.keys(after).length };
      })() };
    });
  },
};
const fare = {
  id: 'playground-fare',
  title: 'Playground during and after a fare: Jump there in a pickup; after the fare a marker shows its card again',
  query: { view: 'marina' },
  minutes: 40, viewport, page,
  async run(s) {
    const open = await s.step('Open the game and press Drive', () => drive(s, fare.query));
    if (!open.ok) return;
    await s.step('Before any fare: a marker shows its card (Green Street jump)', async () => {
      const v = await jumpThere(s, 'jump-green');
      const w = await lineUp(s);
      await s.key('x');
      await s.until('the card to close', (v) => pg(v).phase === 'free', { sim: 5, wall: 20 });
      return { at: { x: round(v.car.x), z: round(v.car.z) }, card: pg(w).card };
    });
    await s.step('Pad B at a marker is the car\'s own (its line stays, the driver stays in), pad X starts the run', async () => {
      // (issue 518, 2026-12-25: A boosts and B drifts, so what offers itself on the street takes X, the button that also takes a rider)
      await jumpThere(s, 'jump-taylor');
      await lineUp(s);
      await s.tap(HAND.drift, 8);
      await s.pass(1);
      if (s.last.onFoot) throw new StepFailed('Pad B at the marker also got the driver out of the cab');
      if (pg(s.last).phase !== 'intro') throw new StepFailed(`Pad B at the marker put its line away (playground "${pg(s.last).phase}")`);
      await jumpThere(s, 'jump-green');
      await lineUp(s);
      await s.tap(HAND.fare, 8);
      const started = await s.until('the count', (v) => ['count', 'run'].includes(pg(v).phase), { sim: 3, wall: 20 }).catch(() => null);
      if (!started) throw new StepFailed(`Pad X at the marker did not start the run (playground "${pg(s.last).phase}")`);
      // (Stop: it is over at once and leaves no card, issue 491. Pad B on a result: playground-jumps)
      await s.key('x');
      await s.until('the run to be over (X)', (v) => pg(v).phase === 'free', { sim: 5, wall: 20 });
      return { startedBy: 'pad X', stoppedBy: 'X' };
    });
    const book = () => {
      let asked = -100;
      return s.until('a booking', (v) => v.fare.phase === 'pickup' && v.fare.target, { sim: 60,
        fail: (v) => { if (!v.fare.target && v.t - asked > 8) { asked = v.t; askRider(s).catch(() => {}); } return null; } });
    };
    // (from PR 380 on a point on the map is the player's own goal at once)
    if (await s.eval(() => typeof globalThis.__fogPlayground.goal === 'function')) await s.step('A point on the map is the goal: the booked pickup ends, none comes while it stands, its × puts it away', async () => {
      await s.goal({ kind: 'brake' });
      const cents = (await book()).earnings?.cents, goal = () => s.eval(() => globalThis.__fogPlayground.goal());
      await s.key('l');
      await s.until('the map (L)', (v) => pg(v).mapOpen, { sim: 5, wall: 30 });
      await pickOnMap(s, 'jump-jones');
      await s.until('the waypoint', (v) => pg(v).waypoint?.id === 'jump-jones', { sim: 5, wall: 30 });
      await s.key('l');
      await s.until('the map to close', (v) => !pg(v).mapOpen, { sim: 5, wall: 30 });
      await s.pass(1);
      const first = await goal();
      if (!(first?.metres > 30)) throw new StepFailed('The point on the map is not the goal', { goal: first });
      // (a free cab books its next rider after a few seconds: not now)
      for (let n = 0; n < 20; n++) {
        const v = await s.view();
        if (v.fare.phase) throw new StepFailed(`With a point on the map the fare is in the phase "${v.fare.phase}" after ${n} s`, { goal: await goal() });
        if (v.earnings?.cents !== cents) throw new StepFailed(`The point on the map changed the money from ${cents} to ${v.earnings?.cents} cents`);
        await s.pass(1);
      }
      const last = await goal();
      if (!last) throw new StepFailed('The goal went away by itself, with the cab standing');
      await s.click('#pg-way');
      await s.pass(.5);
      if (await goal()) throw new StepFailed('The × of the card under the small map did not put the goal away');
      return { label: first.label, metres: [round(first.metres), round(last.metres)] };
    }, { task: '#493' });
    // (the map's rule from PR 380 on: its buttons never refuse, a booked pickup ends first and costs nothing. Before it, a jump
    // in a fare was refused. Both are right here, and nothing in between: no jump with the rider still booked, no money gone)
    const booked = await s.step('Book a fare, then L and "Jump there": refused, or the pickup ends and the cab goes', async () => {
      await jumpThere(s, 'jump-chestnut').catch(() => null);
      await s.goal({ kind: 'brake' });
      await putAway(s);
      const at = await book(), before = s.last.car, cents = at.earnings?.cents;
      await s.key('l');
      await s.until('the map (L)', (v) => pg(v).mapOpen, { sim: 5, wall: 30 });
      await pickOnMap(s, 'jump-jones');
      await s.until('the waypoint', (v) => pg(v).waypoint?.id === 'jump-jones', { sim: 5, wall: 30 });
      await s.quiet('moved', 10);
      await s.click('#pg-map .sel button.jump');
      const far = (v) => Math.hypot(v.car.x - before.x, v.car.z - before.z);
      const v = await s.until('the refusal or the jump', (v) => pg(v).toast || far(v) > 5, { sim: 8, wall: 40 });
      if (far(v) <= 5) {
        await s.key('l');
        // (refused for another reason, such as "No clear street there", is not the fare guard)
        if (!/fare/i.test(pg(v).toast)) throw new StepFailed(`"Jump there" in a fare was refused, but not for the fare: "${pg(v).toast}"`);
        return { toast: pg(v).toast, fare: v.fare.phase };
      }
      for (let n = 0; n < 40 && await s.eval(() => Boolean(globalThis.__fogPlayground.hopping?.())); n++) await s.pass(.25);
      const w = await s.view();
      if (w.fare.phase === 'pickup') throw new StepFailed(`"Jump there" moved the cab ${round(far(w))} m with the rider still booked`);
      if (w.earnings?.cents !== cents) throw new StepFailed(`"Jump there" in a pickup changed the money from ${cents} to ${w.earnings?.cents} cents`);
      await s.goal({ kind: 'brake' });
      await putAway(s);
      await book();
      return { jumped: round(far(w)), fare: w.fare.phase ?? null };
    }, { task: '#493' });
    if (!booked.ok) return;
    await s.step('Key Y at the marker of a jump, with the rider booked: no chapter of the story begins, and the rider stays booked', async () => {
      const story = () => s.eval(() => { const m = globalThis.__fogMissions, line = document.getElementById('sticky-next'); return { next: m?.nextChapter?.() ?? null, live: m?.live?.() ?? null, line: line?.checkVisibility() ? line.innerText : null }; });
      const a = await story(), before = await s.view();
      if (!a.next) return { skipped: 'the story has no next chapter here' };
      await s.key('y'); await s.pass(3);
      const b = await story(), v = await s.view(), moved = Math.hypot(v.car.x - before.car.x, v.car.z - before.car.z);
      if (b.live) throw new StepFailed(`Key Y began "${b.live}", with a rider booked and nothing on the screen that names it`, { a, b });
      if (v.fare.phase !== 'pickup' || v.fare.tripId !== before.fare.tripId || moved > 5) throw new StepFailed(`After key Y the fare is "${v.fare.phase}", and the car is ${round(moved)} m away`, { a, b });
      return { next: a.next, line: a.line };
    }, { task: '#573' });
    // (the booked fare, driven as the fares scenarios drive it: the pickup, the drop-off, the receipt)
    const paid = await (async () => {
      const t = s.last.fare.target;
      const pick = await s.step('Fare: pull up at the pickup', () => s.drive('the rider to get in', { kind: 'route', stop: { x: t.x, z: t.z, heading: t.heading, s: t.s } },
        (v) => v.fare.phase === 'drop', { sim: 300, stall: 75, progress: (v) => (v.fare.phase === 'pickup' && Math.abs(v.car.speed) < .7 && v.bot.input?.arrived ? 1e9 : v.route.s) }));
      if (!pick.ok) return false;
      const d = s.last.fare.target, trip = s.last.fare.tripId;
      const drop = await s.step('Fare: drive to the drop-off and get paid', async () => {
        await s.drive('the drop-off', { kind: 'route', stop: { x: d.x, z: d.z, heading: d.heading, s: d.s } }, (v) => v.fare.phase === 'complete', { sim: 600, stall: 90, progress: (v) => v.route.s });
        return { amount: receiptOf(await s.until('the receipt', (v) => receiptOf(v, trip), { sim: 60 }), trip).amount };
      });
      return drop.ok;
    })();
    if (!paid) { const again = await driveFare(s, 2); if (!again) return; }
    await s.step('After the paid fare: a marker shows its card again', async () => {
      await s.goal({ kind: 'brake' });
      await s.until('the cab to stand', (v) => Math.abs(v.car.speed) < .5, { sim: 20 });
      // (the shift may book the next rider by itself: wait until no fare is under way)
      const v = await jumpThere(s, 'jump-green');
      const w = await s.until('the card', (v) => pg(v).phase === 'intro', { sim: 8 }).catch(() => null);
      if (!w) throw new StepFailed(`After a paid fare the Green Street marker shows no card (fare "${s.last.fare.phase}", the cab ${round(Math.hypot(s.last.car.x - v.car.x, s.last.car.z - v.car.z))} m from where it was put, ${round(Math.abs(s.last.car.speed))} m/s)`, { fare: s.last.fare.phase });
      await s.key('x');
      return { card: pg(w).card };
    });
  },
};

/** A ramp truck from the start menu: flat out, middle and too slow; land; roll; drive on. */
function stuntScenario(site, name) {
  const id = 'jump-' + site;
  return {
    id: site,
    title: `Stunt: the ${name} from the start menu, flat out, 14 m/s and too slow`,
    query: { view: site },
    minutes: 30, viewport, page,
    async run(s) {
      const open = await s.step('Open the game at the ramp truck and press Drive', async () => {
        const o = await drive(s, { view: site });
        const c = await challenge(s, id);
        const fx = Math.sin(c.start.heading), fz = -Math.cos(c.start.heading);
        const along = (s.last.car.x - c.crest.x) * fx + (s.last.car.z - c.crest.z) * fz;
        return { ...o, beforeLip: round(-along), heading: round(s.last.car.heading, 2), truckHeading: round(c.start.heading, 2) };
      });
      if (!open.ok) return;
      const c = await challenge(s, id);
      for (const [label, top] of [['flat out', FLAT_OUT[s.o.skill] ?? 36], ['14 m/s', 14], ['too slow, 4 m/s', 4]]) {
        await s.step(`Up the ramp ${label}`, async () => {
          const start = s.last.car, fx = Math.sin(start.heading), fz = -Math.cos(start.heading);
          // (from where the cab stands, through the lip, 120 m on: the free stunt, no playground run)
          const line = dense([[start.x, start.z], [c.crest.x, c.crest.z], [c.crest.x + Math.sin(c.start.heading) * 120, c.crest.z - Math.cos(c.start.heading) * 120]]);
          void fx; void fz;
          await s.goal({ kind: 'points', points: line, top, kickdown: kicksDown(top) });
          let maxAir = 0, maxY = -1e9, rolled = null, topSpeed = 0;
          const v = await s.until('past the lip and 40 m on', (v) => { const f = (v.car.x - c.crest.x) * Math.sin(c.start.heading) - (v.car.z - c.crest.z) * Math.cos(c.start.heading); return f > 40 && v.car.grounded; }, { sim: 40, every: 150,
            fail: (v) => { maxAir = Math.max(maxAir, pg(v).car.airTicks ?? 0); maxY = Math.max(maxY, v.car.y); topSpeed = Math.max(topSpeed, v.car.speed); if (pg(v).tumble && !rolled) rolled = { x: round(v.car.x), z: round(v.car.z) }; return null; } });
          await s.goal({ kind: 'brake' });
          const after = await settle(s, rolled);
          // (flat out the cab must leave the deck's lip and fly: the deck rises 2.85 m)
          if (top >= 20 && maxAir < 20) throw new StepFailed(`Flat out (${round(topSpeed)} m/s) the cab got ${maxAir} ticks of air: it did not fly off the ramp truck (max y ${round(maxY)})`);
          return { topSpeed: round(topSpeed), maxAirTicks: maxAir, maxY: round(maxY), landedAt: { x: round(v.car.x), z: round(v.car.z) }, after };
        });
        await s.step(`After ${label}: the car drives on`, () => driveOn(s, 10));
        await s.step('Back to the ramp: L, the truck, "Jump there", Not now (X)', async () => {
          await jumpThere(s, id);
          await putAway(s);
        });
      }
    },
  };
}

export const scenarios = [jumps, fare, stuntScenario('stunt-lot', 'Old Mason ramp truck'), stuntScenario('stunt-beach', 'East Beach ramp truck')];
