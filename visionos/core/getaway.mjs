// The getaway after the opening race (sticky/second-game.mjs: the ten-minute route's second game, owner 2026-12-24: "the second
// thing I should do should be like one of the fun examples") and the list after that race (race-end/: owner 2026-12-30, "once the
// race ends, have the option to do another race. Or if there's something in the area"). The game's own modules run here as the
// page runs them: the mission (getaway/mission.js) by its runner (missions/run.mjs), its hunters (missions/chase/: cars of the
// traffic, borrowed where the player cannot see them), its words (missions/lines.mjs), the list's rules (race-end/choice.mjs) and
// the loop's result (sticky/presidio-run.mjs, second-game.mjs). This file is the page's glue: missions/index.js's `street` and
// `hud`, street-events/env.js's hands (the people near a point, what stands, the drawing pools, the sound), race-end/view.js's
// offer and pad, and sticky/index.js's offerAfterOpening, startSecond and showRunCard.
//
// What the page draws the app draws from what is recorded here: the start card, "GO!", the words in the middle and the end as
// events; the goal box, the signs of the cars and the bag's bar as the state (view()); the pools' things (the light bars on the
// hunters' roofs, the spike strips, the money out of the window, the sparks, the smoke) each tick, packed (frame()).
import { createRun } from '../../waterfront/missions/run.mjs';
import { MISSIONS } from '../../waterfront/missions/table.mjs';
import { nearestSpot } from '../../waterfront/missions/offers.mjs';
import { LINES, createSpeaker } from '../../waterfront/missions/lines.mjs';
import { lineId } from '../../waterfront/voices/lines.mjs';
import { createChase } from '../../waterfront/missions/chase/index.js';
import * as getawayFile from '../../waterfront/getaway/mission.js';
import { createConfetti } from '../../waterfront/street-events/actors/confetti.js';
import { createSparks } from '../../waterfront/street-events/actors/sparks.js';
import { carry } from '../../waterfront/street-events/sound.js';
import { SECOND, secondDone, bestKey } from '../../waterfront/sticky/second-game.mjs';
import { secondWanted } from '../../waterfront/sticky/mission-offer.mjs';
import { startRun, raceDone, runOff, createRun as createLoopRun, saveRun, resultRows, clock as runClock } from '../../waterfront/sticky/presidio-run.mjs';
import { createEndChoice, drivenOn, drivenWay, GROUPS } from '../../waterfront/race-end/choice.mjs';
import { endOffer } from '../../waterfront/race-end/offer.mjs';
import { plus } from '../../waterfront/street-events/pay.js';
import { circleBlocked, segmentBlocked } from '../../src/sim/world.ts';
import { DT } from '../../src/sim/contract.ts';

/** The getaway's row of the missions' table: its name, goal, card and pay, and its file (missions/table.mjs `load`), here at hand. */
export const GETAWAY_ROW = Object.freeze({ ...MISSIONS.find((r) => r.id === SECOND.id), load: () => getawayFile });
/** missions/index.js: faster than this (m/s: 20 mph) one that begins where the car is does not stop it (ROLL_V). */
export const ROLL_V = 9;
/** sticky/index.js AFTER_OPENING_S: the list's lit getaway starts by itself after so long (s). */
export const AFTER_OPENING_S = 10;
/** street-events/sound.js: at most so many of these cues at once (MOST). */
export const SOUNDS_MOST = 10;
/** street-events/actors/index.js SIZES: the shared boxes, the sparks' streaks and the smoke's puffs. */
export const POOL_SIZES = Object.freeze({ boxes: 320, streaks: 56, puffs: 64 });
/** sticky/index.js startId: the opening race's start (opening.at?.id ?? opening.at ?? 'ferry'): the headset's opening is the Ferry Building's. */
export const OPENING_START = 'ferry';
/** sticky/index.js showRunCard's buttons, in its words. */
export const RUN_CARD = Object.freeze({ caught: 'Caught', newBest: 'New best', retry: 'Try again', again: 'Race again', free: 'Keep driving' });
/** street-events/pay.js plus(): "+$7", "+$18.40". */
export { plus };

/**
 * A pool of one shape as street-events/actors/pool.js hands it out (take(n): a block of n in a row, or null), recording each
 * thing's place, turn, size and tint for the app instead of an instanced mesh's matrices. `look` is smoke.js's one hand more.
 */
export function createRecordPool(size) {
  const used = new Array(size).fill(false), things = new Array(size).fill(null);
  function take(n) {
    let from = -1;
    for (let i = 0, run = 0; i < size; i++) { run = used[i] ? 0 : run + 1; if (run === n) { from = i - n + 1; break; } }
    if (from < 0) return null;
    for (let i = from; i < from + n; i++) { used[i] = true; things[i] = { at: null, q: [0, 0, 0, 1], s: [1, 1, 1], c: [1, 1, 1], look: null }; }
    let free = false;
    return {
      n, from,
      put(i, x, y, z, turn = 0, s = 1) {
        if (free) return;
        const t = things[from + i];
        t.at = [x, y, z];
        // (pool.js: a compass heading turns about +y by -heading; else a quaternion [x, y, z, w])
        t.q = typeof turn === 'number' ? [0, Math.sin(-turn / 2), 0, Math.cos(-turn / 2)] : [turn[0], turn[1], turn[2], turn[3]];
        t.s = typeof s === 'number' ? [s, s, s] : [s[0], s[1], s[2]];
      },
      hide(i) { if (!free) things[from + i].at = null; },
      tint(i, color) { if (!free) things[from + i].c = Array.isArray(color) ? [color[0], color[1], color[2]] : hexColor(color); },
      look(i, l) { if (!free) things[from + i].look = { thick: l.thick ?? 1, seed: l.seed ?? 0, turn: l.turn ?? 0, floor: l.floor ?? 0 }; },
      free() { if (free) return; free = true; for (let i = from; i < from + n; i++) { used[i] = false; things[i] = null; } },
    };
  }
  return {
    take,
    /** What shows now, in pool order: [{ i, at, q, s, c, look }]. */
    shown: () => things.flatMap((t, i) => (t?.at ? [{ i, ...t }] : [])),
    used: () => used.filter(Boolean).length,
    clear() { used.fill(false); things.fill(null); },
  };
}
/** three.js Color.set(hex): '#rrggbb' in sRGB to linear red, green and blue, as a tint reaches the shader. */
export function hexColor(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return [lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)];
}

/**
 * host: { world, traffic, floor(x, z) (the drawn road's height: main.js streetFloor), people(point) (on foot near a point: main.js
 * `nearbyObjects(point).filter(o => o.person)`), standing(point) (main.js nearbyObjects), rand() (the street's dice), car() (the
 * player's car), eye() ({ x, z, fx, fz }: where the eye is and looks, as the traffic's sight reads it), drag(most, dv, wobble, shake)
 * (main.js act.drag: flat tires), door() (the passenger's door, or null), meter ({ adjust(id, cents) }: the wallet), storage,
 * courses() (race/index.js raceRows: [{ id, name, level, prize, miles, laps, meters, best }]), next() (followOnCourse: { id, name,
 * level } or null), challenges(x, z, n) (playground/index.js nearest: the n nearest [{ id, kind, name, d, ... }]), startChallenge(id)
 * (its startFromMap: true when it goes), stopRace() (race.stop while the result card is up), busy() (a voice on the air) }.
 */
export function createGetaway(host) {
  const { world, traffic } = host;
  const events = [];
  let clock = 0, car = null;
  // ---------------------------------------------------------------- street-events/env.js: the hands of the street
  const boxes = createRecordPool(POOL_SIZES.boxes), streaks = createRecordPool(POOL_SIZES.streaks), puffs = createRecordPool(POOL_SIZES.puffs);
  const confetti = createConfetti(boxes, { rand: host.rand }), sparks = createSparks(streaks, { rand: host.rand });
  const actors = { boxes, puffs, streaks, confetti, sparks, fly(dt) { confetti.frame(dt); sparks.frame(dt); }, still() { confetti.clear(); sparks.clear(); } };
  // (street-events/sound.js play: quieter the further away, none under 0.04, at most SOUNDS_MOST at once)
  let sounding = [];
  const sound = {
    play(score, point = null, { after = 0, gain = 1 } = {}) {
      sounding = sounding.filter((end) => end > clock);
      if (sounding.length >= SOUNDS_MOST) return;
      const near = point && car ? carry(Math.hypot(point.x - car.x, point.z - car.z)) : 1;
      if (near * gain < 0.04) return;
      sounding.push(clock + after + score.seconds);
      events.push({ type: 'street-sound', id: score.id, level: score.level * near * gain, after });
    },
  };
  // (env.js people: who asks about the same 6 m square within 0.4 s gets the same answer; it reaches 11 m from its middle)
  const asked = new Map(); let askedAt = 0;
  function people({ x, z }) {
    if (clock - askedAt > 0.4) { asked.clear(); askedAt = clock; }
    const i = Math.round(x / 6), j = Math.round(z / 6), key = (i + 2e4) * 4e4 + j + 2e4;
    let list = asked.get(key);
    if (!list) asked.set(key, list = host.people({ x: i * 6, z: j * 6 }) ?? []);
    return list;
  }
  // (the camera of cars.js hiddenFrom: the eye where the app gave it, looking where it looks, at the game's camera's height over the car)
  const camera = {
    position: { x: 0, y: 0, z: 0 },
    getWorldDirection(out) { const e = host.eye(); const n = Math.hypot(e.fx, e.fz) || 1; out.set(e.fx / n, 0, e.fz / n); return out; },
  };
  const placeCamera = () => { const e = host.eye(); camera.position.x = e.x; camera.position.z = e.z; camera.position.y = (car?.y ?? 0) + 1.2; };
  // (missions/index.js cast: who a mission brings along, people in the street and somebody on the back seat)
  const cast = { people: [], rider: null };
  // (env.js of(owner): each its own stop in the traffic, given back with drop)
  const scenes = new Map(), stops = () => traffic.scene([...scenes.values()].flat());
  const after = new Set();
  const env = (owner) => ({
    rand: host.rand, ground: host.floor, actors, sound, traffic: { ...traffic, scene(points) { if (points.length) scenes.set(owner, points.map(({ x, z }) => ({ x, z }))); else if (!scenes.delete(owner)) return; stops(); } },
    camera, ctx: { standing: host.standing }, people,
    blocked: (x, z, r) => circleBlocked(world, x, z, r), hides: (ax, az, bx, bz) => segmentBlocked(world, ax, az, bx, bz),
    time: () => clock, car: () => car,
    place: () => false, push: () => false, drag: (most, dv, wobble, shake) => host.drag(most, dv, wobble, shake) === true, later: (fn) => { after.add(fn); },
    // (the camera of a short scene: the headset's view is the player's own head, which nothing turns)
    shot: () => {},
    cast: { people(list) { cast.people = list ?? []; }, rider(who) { cast.rider = who ?? null; }, door: () => host.door?.() ?? null, ready: () => true },
  });
  // ---------------------------------------------------------------- missions/lines.mjs: what is said out loud, when it has been recorded
  // (voices/clips.js: the recording is `assets/voices/<voice>/<lineId(text)>.mp3`; the event names it)
  const speaker = createSpeaker((voice, text, later) => { events.push({ type: 'voice-line', voice, text, id: lineId(text), after: later }); return true; }, () => 'a', () => {}, () => host.busy?.() === true);
  // ---------------------------------------------------------------- missions/hud.js, as the state the app draws
  const shown = { card: null, goal: '', live: '', bar: null, hot: false, signs: [], target: null, over: null, go: null };
  // (hud.js say: the words in the middle, `say(text, seconds = 1.2, color = '#fff', end = false)`; they slam in, stand and go)
  const say = (text, seconds = 1.2, color = '#fff', end = false) => { events.push({ type: 'mission-flash', text: String(text ?? ''), seconds, color, end }); };
  let dressed = null; // (hud.js `row`: the last card's, kept after its clear)
  const hud = {
    card(row) { dressed = row; shown.card = { id: row.id, name: row.name, goal: row.goal, color: row.color, icon: row.icon }; shown.over = null; events.push({ type: 'mission-card', ...shown.card }); },
    go(word) { shown.go = word; events.push({ type: 'mission-go', word }); say(word ?? 'GO!', 0.9, dressed?.color); },
    goal(text, loud) { shown.goal = text; if (loud) say(text, 1.6); },
    live(text) { shown.live = text; },
    bar(v, hot) { shown.bar = v; shown.hot = Boolean(hot); },
    signs(list) { shown.signs = [...list]; },
    target(p) { shown.target = p ? { x: p.x, z: p.z } : null; },
    flash: (text, seconds, color) => say(text, seconds, color),
    over(out) { say(out.title, 1.5, out.won ? '#8df0b0' : '#ff8a7a', true); shown.over = { won: out.won, title: out.title, stars: out.stars, cents: out.cents, lines: [...out.lines] }; events.push({ type: 'mission-over', ...shown.over }); },
    result() {},
    clear(why) { for (const k of ['card', 'target', 'over', 'go', 'bar']) shown[k] = null; shown.goal = shown.live = ''; shown.signs = []; shown.hot = false; events.push({ type: 'mission-clear', why }); },
  };
  const listeners = new Set();
  let paid = 0;
  const street = {
    env,
    along(from, to, k) {
      const lerp = (a, b) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
      return { x: from.x + (to.x - from.x) * k, z: from.z + (to.z - from.z) * k, y: from.y + (to.y - from.y) * k, heading: lerp(from.heading, to.heading), speed: to.speed, lateral: to.lateral ?? 0, grounded: to.grounded !== false };
    },
    drop(owner) { if (scenes.delete(owner)) stops(); cast.people = []; cast.rider = null; },
    chase: ({ street: own, ...options }, e) => createChase(own ? { ...e, ...own } : e, options),
    say: (id, moment) => speaker.say(id, moment),
  };
  const run = createRun({
    hud, street,
    // (missions/index.js done: the loop's own card tells what it paid, `hands.pay.add(out.cents); hands.pay.settle()`)
    done(row, out) {
      if (out.cents) { paid++; host.meter?.adjust?.('happening:se-getaway-' + paid, out.cents); events.push({ type: 'mission-pay', cents: out.cents, text: plus(out.cents) }); }
      return {};
    },
    told(event) { for (const fn of [...listeners]) fn({ ...event }); },
    warn: (...a) => events.push({ type: 'mission-warn', text: a.map(String).join(' ') }),
  });
  let last = null;
  // ---------------------------------------------------------------- sticky/index.js: the loop's run, the list, the second game, the card
  let loop = createLoopRun(), runT = 0, card = null;
  listeners.add((e) => {
    const before = loop;
    loop = secondDone(loop, e);
    if (loop !== before && loop.phase === 'done') showRunCard();
  });
  /**
   * sticky startSecond, missions/index.js play(SECOND.id, { from: 'loop' }): the getaway begins where the car is (`here`: rolling over
   * ROLL_V, the nearest of the row's spots its number). With `retry` (play's `if (retry && run.again()?.id === id) return again(from);`)
   * it begins again where the lost one began: begin's `if (atWheel && far < NEAR_M) { letGo(loop); if (ctx.act.place(at)) return
   * start(...) }`, the car put back there, standing; further than NEAR_M the game's hop picture takes it there, here the same place.
   */
  function startSecond(retry = false) {
    if (!car || run.live()) return false;
    speaker.ready(SECOND.id);
    const was = retry ? run.again() : null;
    if (was && was.id === SECOND.id) {
      const at = { x: was.pose.x, z: was.pose.z, heading: was.pose.heading };
      if (!host.place?.(at)) return false;
      car = host.car();
      return run.begin(GETAWAY_ROW, was.spot, { pose: at, from: was.from ?? 'loop', stage: was.stage, retry: true });
    }
    return run.begin(GETAWAY_ROW, nearestSpot(GETAWAY_ROW, car).spot, { pose: { x: car.x, z: car.z, heading: car.heading }, from: 'loop', rolling: Math.abs(car.speed) > ROLL_V });
  }
  /** sticky showRunCard: one headline, three stars, three rows, the buttons. */
  function showRunCard() {
    const done = loop, r = done.result, second = done.mission ?? null;
    const { record, improved } = saveRun(host.storage, r, second ? bestKey(OPENING_START) : undefined);
    const caught = Boolean(second && !second.won);
    card = { title: caught ? RUN_CARD.caught : runClock(r.seconds), best: improved ? RUN_CARD.newBest : '', stars: r.stars.map((s) => ({ got: s.got, text: s.text })),
      starCount: r.starCount, next: r.next, rows: resultRows(done, record, null), buttons: [...(caught ? ['retry'] : []), 'again', 'free'],
      words: { retry: RUN_CARD.retry, again: RUN_CARD.again, free: RUN_CARD.free } };
    events.push({ type: 'run-card', ...card });
  }
  /** A press on the card: 'retry' (caught: the getaway again from right here), 'again' (the opening race once more), 'free'. */
  function pressCard(id) {
    if (!card) return false;
    const done = loop;
    card = null;
    events.push({ type: 'run-card', clear: true });
    if (id === 'retry') { loop = startSecond(true) ? { ...done, phase: 'mission' } : createLoopRun(); return true; }
    loop = createLoopRun();
    if (id === 'again') events.push({ type: 'race-end', go: 'again' });
    return true;
  }
  // race-end/view.js: the list on the screen, its count and the pad
  const choice = createEndChoice();
  let spec = null, from = null, on = null, afterOpenings = 0;
  const dropped = () => { const s = spec; spec = null; s?.gone?.(); };
  const take = (id) => { const c = spec?.choices.find((it) => it.id === id); const s = spec; spec = null; if (c) c.run(); else if (id === 'drive') s?.drive?.(); };
  /**
   * sticky offerAfterOpening over race-end/offer.mjs endOffer: the getaway first, the next race, this race again, the other races,
   * things close by. endOffer's race is the drive's courses (host.courses: race/index.js raceRows), and a race picked is the app's to
   * start (event 'race-end' go 'race'); its missions none: of the game's table the drive runs only the getaway, which `not` keeps out
   * of the rows anyway, so robotaxi, bomb and heist are not offered; its playground the drive's challenges (host.challenges, and a row
   * picked is the playground's startFromMap: the car taken there under the hop's picture).
   */
  /** globalThis.__fogPlayground as race-end/offer.mjs asks it: the nearest challenges (`nearest`) and "Start now" (`startFromMap`). */
  const listPlayground = () => (host.challenges ? { nearest: (x, z, n) => host.challenges(x, z, n), startFromMap: (id) => host.startChallenge?.(id) ?? false } : null);
  function offerAfterOpening(raced, crissyRow = false) {
    const wantSecond = loop.phase === 'race' && secondWanted(null);
    const next = host.next?.() ?? null;
    const at = car ? { x: car.x, z: car.z, heading: car.heading, speed: car.speed } : { x: 0, z: 0, heading: 0, speed: 0 };
    const race = {
      raceRows: () => host.courses?.() ?? [],
      goRace: (id) => { if (id) events.push({ type: 'race-end', go: 'race', id }); return Boolean(id); },
      stop: () => {},
    };
    const choices = endOffer({ race, missions: null, playground: listPlayground(), car: at, next: next?.id ?? null,
      not: wantSecond ? [SECOND.id] : [], leave: (id) => { if (id !== 'again') loop = runOff(loop); },
      first: [
        ...(wantSecond ? [{ id: 'getaway', label: 'Getaway', note: 'Right here', run: () => { loop = startSecond() ? raceDone(loop, raced, runT, 'mission') : runOff(loop); } }] : []),
        // (the calm ride, issue 911: only from the Ferry Building's line on Marina Blvd, where its way to Crissy Field starts; the
        // finish note goes with it, `finishNote?.remove()`: event 'park-off')
        ...(crissyRow ? [{ id: 'crissy', label: 'Passenger at Crissy Field', note: 'A calm ride to Fort Point · the Presidio',
          run: () => { loop = host.startParkRide?.({ at: 'crissy' }) ? raceDone(loop, raced, runT, 'fare') : runOff(loop); events.push({ type: 'park-off' }); } }] : []),
      ],
      again: () => { loop = createLoopRun(); events.push({ type: 'race-end', go: 'again' }); } });
    const s = { key: 'opening:' + ++afterOpenings, choices, pick: wantSecond ? SECOND.id : 'next', autoS: wantSecond ? AFTER_OPENING_S : null, stays: !wantSecond,
      drive: () => { loop = runOff(loop); }, gone: () => { if (loop.phase === 'race') loop = runOff(loop); } };
    if (!choice.open(s.key, choices.map((c) => c.id), { pick: s.pick, autoS: s.autoS, stays: s.stays })) { loop = runOff(loop); return false; }
    spec = s; from = at ? { x: at.x, z: at.z, gas: 0 } : null; on = null;
    events.push({ type: 'race-end', go: 'list', key: s.key });
    return true;
  }
  /**
   * main.js raceEndFrame: the list after a race with a result card (race/index.js afterRace: a course of the drive's list), over the
   * same endOffer: the next race, this race again (`race.resultUp() ? race.rematch() : race.goRace(after.now, car)`: here the app starts
   * the course anew, event 'race-end' go 'race'), the other races. Nothing lit starts by itself (that is a trainer rider's count), and
   * it stays until a row is taken, it is closed or the cab has driven on (`stays: true`); closed, the result card goes with it
   * (`drive: () => { if (race.resultUp()) race.stop(car); }`, host.stopRace).
   */
  function offerAfterRace(after) {
    const at = car ? { x: car.x, z: car.z, heading: car.heading, speed: car.speed } : { x: 0, z: 0, heading: 0, speed: 0 };
    const race = {
      raceRows: () => host.courses?.() ?? [],
      goRace: (id) => { if (id) events.push({ type: 'race-end', go: 'race', id }); return Boolean(id); },
      stop: () => host.stopRace?.(),
    };
    const again = () => { if (after.now) events.push({ type: 'race-end', go: 'race', id: after.now }); };
    const choices = endOffer({ race, missions: null, playground: listPlayground(), car: at, now: after.now, next: after.next?.id ?? null, again });
    const s = { key: after.key, choices, pick: null, autoS: null, stays: true, drive: () => host.stopRace?.() };
    if (!choice.open(s.key, choices.map((c) => c.id), { pick: s.pick, autoS: s.autoS, stays: s.stays })) return false;
    spec = s; from = { x: at.x, z: at.z, gas: 0 }; on = null;
    events.push({ type: 'race-end', go: 'list', key: s.key });
    return true;
  }
  function listFrame(dt, gas, stale) {
    if (!choice.up()) { if (spec) dropped(); return; }
    if (stale) { choice.close(); dropped(); return; }
    if (spec?.stays && car && from) {
      const at = { x: car.x, z: car.z };
      on = drivenOn(on, { meters: drivenWay(on, from, at), gas, dt }); from = at;
      if (on.away) { choice.close(); dropped(); return; }
    }
    const id = choice.step(dt, { hold: false });
    if (id) take(id);
  }

  return {
    /**
     * The opening race's green light (sticky runFrame: `beginRun()`): the loop's clock starts. The race's line: `raced` { place, of,
     * seconds, cents } once its place has had the screen; `booked` the old fare instead (no list then).
     */
    raceStarted() { loop = startRun(runT); },
    raceLeft() { loop = runOff(loop); },
    /** main.js raceEndFrame, once a race's result card is up (race.afterRace's { key, now, opening, next }): the list after it. */
    afterRace(after) {
      car = host.car();
      return after ? offerAfterRace(after) : false;
    },
    afterLine(raced, { booked = false, crissyRow = false } = {}) {
      // (sticky reads `get().car` as the list opens: the car after this tick)
      car = host.car();
      if (booked) { loop = raceDone(loop, raced, runT, 'fare'); return false; }
      return offerAfterOpening(raced, crissyRow);
    },
    /** One tick, after the car's (missions/index.js frame with one tick in it). `g`: { car, gas (0 to 1), racing, driver (the player at the wheel) }. */
    step(g) {
      runT += DT; clock += DT;
      car = g.car;
      placeCamera();
      speaker.step(DT);
      // (missions/index.js frame, one tick in it: `if (!last || Math.hypot(now.x - last.x, now.z - last.z) > 25 + Math.abs(now.speed) *
      // f.ticks * (1.5 / 60)) last = { ...now };`: put elsewhere at once, not driven through what stands between)
      const now = { x: car.x, y: car.y, z: car.z, heading: car.heading, speed: car.speed, lateral: car.lateral ?? 0, grounded: car.grounded !== false };
      if (!last || Math.hypot(now.x - last.x, now.z - last.z) > 25 + Math.abs(now.speed) * (1.5 / 60)) last = now;
      // (something else has the car: the mission ends, without a word)
      if (run.live() && (g.racing || !g.driver)) run.close('race');
      if (run.live()) {
        run.step(1, last, now, null, null);
        run.draw(DT, now);
      }
      for (const fn of after) { let done = true; try { done = fn(DT); } catch { done = true; } if (done) after.delete(fn); }
      // (sticky's stale: `race.info().phase !== 'idle' || missionLive(...) || ['count', 'run'].includes(playground.phase())`; and
      // main.js away(): the list goes once the player is not at the wheel, `if (mode !== 'driver') { ... raceEnd.close(); }`)
      listFrame(DT, g.gas ?? 0, g.racing || !g.driver || run.live() !== null || host.stale?.() === true);
      actors.fly(DT);
      // (`last = { x: now.x, y: now.y, z: now.z, heading: now.heading, speed: now.speed, lateral: now.lateral, grounded: now.grounded };`)
      last = now;
    },
    /** The player ends it (key X, the controller's X held): one that is decided goes on to its end, and is paid. */
    leave: () => run.leave(),
    close: (why = 'cancel') => run.close(why),
    /** The car stands under the start card (one under way drives on). */
    holds: () => run.holds(),
    live: () => run.live(),
    phase: () => run.phase(),
    /** Is the list after a race up (race-end's `__fogRaceEnd.up()`, which the loops read as a card on the screen)? */
    listUp: () => choice.up(),
    /** The list's pad (race-end/view.js pad): new presses. True when the list took them. */
    pad({ left = false, right = false, up = false, down = false, a = false, b = false } = {}) {
      if (!choice.up()) return false;
      const autoS = spec?.autoS ?? null;
      if (left || up) choice.move(-1, autoS); else if (right || down) choice.move(1, autoS);
      if (a) take(choice.take());
      else if (b) { choice.take('drive'); take('drive'); }
      return true;
    },
    /** A row of the list picked by its id (a look and a pinch), or 'drive'. */
    pick(id) { if (!choice.up()) return false; choice.take(id); take(id); return true; },
    pressCard,
    takeEvents() { return events.splice(0); },
    /** The list as race-end/view.js draws it: { key, lit, left (s or null), rows: [{ id, group, heading, label, note }] } or null. */
    list() {
      if (!choice.up() || !spec) return null;
      let group = null;
      return { key: spec.key, lit: choice.lit(), left: choice.left(), rows: spec.choices.map((c) => { const heading = c.group && c.group !== group ? GROUPS[c.group] ?? c.group : null; group = c.group ?? group; return { id: c.id, group: c.group ?? null, heading, label: c.label, note: c.note ?? '' }; }) };
    },
    card: () => card,
    /** missions/index.js people(): who the mission has in the street (the stranger who runs up to the cab), walkers among the guests. */
    people: () => cast.people,
    /** missions/index.js rider(): who rides along, { id, in } (0 not here yet, up to 1 in the seat), or null. */
    rider: () => cast.rider,
    /** The mission on the screen (missions/hud.js): its card, goal box and end; and who is in the street or on the back seat for it. */
    view() {
      const s = run.state();
      if (!s) return null;
      return { id: s.id, phase: s.phase, t: s.t, card: shown.card, go: shown.go, goal: shown.goal, live: shown.live, bar: shown.bar, hot: shown.hot, signs: [...shown.signs], over: shown.over,
        people: cast.people.map((p) => ({ id: p.id, x: p.x, y: p.y, z: p.z, heading: p.heading, v: p.v })), rider: cast.rider ? { id: cast.rider.id, in: cast.rider.in } : null };
    },
    /** The mission's own numbers (getaway/mission.js info) for tests, or null. */
    info: () => run.state()?.info ?? null,
    /** The hunters' cars in the traffic's list now, with the paint the chase gave them: [{ index, paint }]. */
    painted: () => traffic.vehicles.flatMap((v, index) => (v.lent && v.lent.drive ? [{ index, paint: v.paint }] : [])),
    /** The pools' things now: { boxes, streaks, puffs } as createRecordPool shows them. */
    things: () => ({ boxes: boxes.shown(), streaks: streaks.shown(), puffs: puffs.shown() }),
    loop: () => loop,
    reset() {
      run.close('cancel'); choice.close(); spec = null; card = null; loop = createLoopRun(); last = null; cast.people = []; cast.rider = null;
      actors.still(); boxes.clear(); streaks.clear(); puffs.clear(); events.length = 0; sounding = []; after.clear();
    },
  };
}
