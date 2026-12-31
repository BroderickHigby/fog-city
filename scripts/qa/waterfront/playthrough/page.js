// The playthrough bot's page side. session.mjs puts this in every page before the game's own scripts
// (bot-core.mjs comes first in the same script, with its exports taken off). Everything is under
// window.__pt; the game is not changed and does not know it is there.
//
//  - Draw gate: with drawing off the WebGL draw calls do nothing, so a frame costs its JavaScript only
//    (the software renderer takes about a second a frame otherwise). __pt.draw(true) draws again, for
//    a picture of a finding.
//  - Clock: performance.now, Date, timers and requestAnimationFrame run on one virtual clock. With the
//    warp off it is the real clock. With the warp on, each drawn frame takes `slice` seconds of game
//    time (the game's ?perf film clock steps the simulation by exactly that), however long the frame
//    took to make: a slow machine plays a whole game in less than its real time, and every timer in the
//    game still agrees with the simulation.
//  - Gamepad: navigator.getGamepads gives the bot's pad, which the game polls on every simulation
//    step, as it polls a real controller.
//  - Bot: follows a path (a race course, the booked fare's route, a waypoint), goes round a slower
//    car, backs off when it is stuck and presses R when that does not help, as a player would.
//  - Watch: every look is a sample; a car that stands when asked to go, a jump across the map, water,
//    a flip and a fare that ends unpaid are findings with the place they happened at.
/* global clamp, wrap, SKILLS, seeded, varySkill, driveInput, alongPath, planAround, nosePlan, OFF_PATH_M, rocketTarget, padFor, createStuck, stepStuck, shiftTotal, withoutLoopPay */
const HZ = 60, DT = 1 / HZ;
const realNow = performance.now.bind(performance);
const realRaf = window.requestAnimationFrame.bind(window);
const realSetTimeout = window.setTimeout.bind(window);
const realClearTimeout = window.clearTimeout.bind(window);
const realSetInterval = window.setInterval.bind(window);
const RealDate = Date;
const game = () => window.__waterfront ?? null;

const pt = (window.__pt = { version: 1, findings: [], trace: [], covered: [], notes: [], screen: screenWatch });
// A scenario's own page file (scenario.page) adds to these: goals[kind](info, game, bot) gives the bot's input
// for a goal of that kind ({ throttle, brake, steer, ... } as the driver's, or { pad: { axes, buttons } } for
// the pad as it is, or { pad: null } when the add-on plays by keys or touches of its own); views[name]() adds
// view.extra[name] to what the scenario reads.
pt.goals = {};
pt.views = {};
// inputHook(input, info, polls), when a page file sets it, is called on every poll of the pad: input is the
// driver's ({ throttle, brake, steer, ... }, null when the bot is idle). It returns the input the pad shows
// ({ pad: null } for a pad at rest, when the hook plays by keys of its own).
pt.inputHook = null;

// ------------------------------------------------------------------ the draw gate
let drawing = !PT_OPTIONS.noDraw;
for (const C of [globalThis.WebGL2RenderingContext, globalThis.WebGLRenderingContext]) {
  if (!C) continue;
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements', 'drawBuffers']) {
    const real = C.prototype[name];
    if (!real || name === 'drawBuffers') continue;
    C.prototype[name] = function (...args) { if (drawing) return real.apply(this, args); };
  }
}
pt.draw = (on) => { drawing = Boolean(on); return drawing; };
pt.drawing = () => drawing;

// ------------------------------------------------------------------ the clock
const warp = { on: false, slice: PT_OPTIONS.slice ?? .1, maxSpeed: PT_OPTIONS.maxSpeed ?? 4, hold: 0, quiet: 0, frames: 0, startV: 0, startReal: 0, last: 0, simSeconds: 0, realSeconds: 0 };
let offset = 0; // virtual = real + offset while the warp is off
function now() {
  if (!warp.on) return realNow() + offset;
  // Inside a frame the clock creeps with real time (a loop that works to a time budget still ends), never
  // past the next frame's own time, and never backwards.
  const t = warp.startV + Math.min(realNow() - warp.startReal, warp.slice * 1000 - .01);
  warp.last = Math.max(warp.last, t);
  return warp.last;
}
performance.now = now;
// (PT_OPTIONS.clockAt: the page's calendar starts at that instant, epoch ms, for a scenario that needs a given day or hour)
let epoch = (Number.isFinite(PT_OPTIONS.clockAt) ? PT_OPTIONS.clockAt : RealDate.now()) - realNow();
class VirtualDate extends RealDate {
  constructor(...args) { if (args.length) super(...args); else super(VirtualDate.now()); }
  static now() { return Math.floor(epoch + now()); }
}
window.Date = VirtualDate;
/** Set the calendar to `ms` (epoch ms) now, as a player's device clock that is changed: performance.now and timers do not jump. */
pt.setDate = (ms) => { epoch += ms - VirtualDate.now(); return VirtualDate.now(); };

// Timers on the virtual clock. With the warp off each one is also set on the real clock, so it fires on time.
const timers = new Map();
let nextTimer = 1;
function runDue() {
  for (;;) {
    const t = now();
    let due = null;
    for (const timer of timers.values()) if (timer.at <= t && (!due || timer.at < due.at || (timer.at === due.at && timer.id < due.id))) due = timer;
    if (!due) return;
    if (due.every === null) timers.delete(due.id);
    else due.at = Math.max(due.at + due.every, t - due.every * 3); // (an interval that fell far behind does not fire in a burst)
    try { due.fn(...due.args); } catch (error) { realSetTimeout(() => { throw error; }, 0); }
  }
}
function arm(timer) {
  if (!warp.on) timer.real = realSetTimeout(runDue, Math.max(0, timer.at - now()) + .5);
}
function addTimer(fn, ms, args, every) {
  if (typeof fn !== 'function') return 0;
  const delay = Math.max(0, Number(ms) || 0);
  const timer = { id: nextTimer++, at: now() + delay, fn, args, every: every ? Math.max(1, delay) : null, real: 0 };
  timers.set(timer.id, timer);
  arm(timer);
  return timer.id;
}
window.setTimeout = (fn, ms, ...args) => addTimer(fn, ms, args, false);
window.setInterval = (fn, ms, ...args) => addTimer(fn, ms, args, true);
window.clearTimeout = window.clearInterval = (id) => { const t = timers.get(id); if (t) { realClearTimeout(t.real); timers.delete(id); } };
// (the real clock's own beat: an interval, and any timer the pump did not reach, still fire)
realSetInterval(runDue, 25);

/**
 * The tab behind another one for `seconds` of the page's clock, as a player leaves it: it says that it is hidden, it draws no
 * frame, its timers run once a second, and the clock goes on. It takes a moment of real time. With the warp off the game then
 * meets the whole time in one frame, as in a browser.
 */
let away = false;
pt.background = async (seconds) => {
  pt.tellHidden(true);
  away = true;
  try {
    for (let n = 0; n < seconds; n++) {
      if (warp.on) { warp.last = warp.startV += 1000; warp.startReal = realNow(); } else offset += 1000;
      runDue();
      if (n % 10 === 9) await new Promise((done) => realSetTimeout(done, 0));
    }
  } finally { away = false; pt.tellHidden(false); }
  return seconds;
};
/** Only tell the page that it lies behind another tab, or that it is back: its frames go on. */
pt.tellHidden = (hidden) => {
  if (hidden) for (const [name, value] of [['hidden', true], ['visibilityState', 'hidden']]) Object.defineProperty(document, name, { configurable: true, get: () => value });
  else { delete document.hidden; delete document.visibilityState; }
  window.dispatchEvent(new Event(hidden ? 'blur' : 'focus'));
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
};

// Animation frames: the game's callbacks wait in a list; each real frame the pump moves the clock, then runs them.
let frameCallbacks = [], nextFrameId = 1, frameAsked = false;
function onFrame() {
  frameAsked = false;
  if (away) { frameAsked = true; realRaf(onFrame); return; }
  // (a quiet hold: the game's frames wait too, so the page is free for input at once; a picture still draws)
  if (warp.on && warp.hold && warp.quiet && !drawing && frameCallbacks.length) { frameAsked = true; realRaf(onFrame); return; }
  const w = game();
  // (a fast machine: game time runs at most `maxSpeed` times the real time, so a load that takes two real
  // seconds is never more than a few game seconds; a frame that comes too soon takes no game time)
  const real = realNow();
  if (warp.on && !warp.hold && w && real - warp.startReal >= warp.slice * 1000 / warp.maxSpeed) {
    warp.realSeconds += Math.min(real - warp.startReal, 5000) / 1000;
    warp.startV += warp.slice * 1000;
    warp.startReal = real;
    warp.last = warp.startV;
    warp.frames++;
    warp.simSeconds += warp.slice;
    w.tick(warp.slice);
    runDue();
  }
  const batch = frameCallbacks;
  frameCallbacks = [];
  const t = now();
  for (const entry of batch) {
    if (entry.cancelled) continue;
    try { entry.fn(t); } catch (error) { realSetTimeout(() => { throw error; }, 0); }
  }
  if (padState.on && bot.goal.kind === 'idle' && now() - bot.lastWatch >= WATCH_MS) { try { bot.read(); } catch (error) { bot.error = String(error?.stack ?? error); } }
}
window.requestAnimationFrame = (fn) => {
  const entry = { id: nextFrameId++, fn, cancelled: false };
  frameCallbacks.push(entry);
  if (!frameAsked) { frameAsked = true; realRaf(onFrame); }
  return entry.id;
};
window.cancelAnimationFrame = (id) => { const e = frameCallbacks.find((c) => c.id === id); if (e) e.cancelled = true; };

/** The warp on (the game's film clock steps the simulation `slice` seconds a frame) or off (the real clock). */
pt.setWarp = (on, slice = warp.slice) => {
  const w = game();
  if (on && !w) return false;
  if (on === warp.on) { warp.slice = slice; return warp.on; }
  if (on) {
    warp.startV = warp.last = now();
    warp.startReal = realNow();
    warp.slice = slice;
    warp.on = true;
    w.film({ clock: true });
  } else {
    offset = now() - realNow();
    warp.on = false;
    w.film(null);
    for (const timer of timers.values()) arm(timer);
  }
  return warp.on;
};
pt.hold = (on) => { warp.hold = Math.max(0, warp.hold + (on ? 1 : -1)); return warp.hold; };
/** A hold in which the game's own frame callbacks wait as well (no game time passes either way): for a page
 *  file that only needs input events handled while it holds, as the touch player does. */
pt.holdQuiet = (on) => { warp.quiet = Math.max(0, warp.quiet + (on ? 1 : -1)); return warp.quiet; };
pt.clock = () => ({ warp: warp.on, slice: warp.slice, frames: warp.frames, hold: warp.hold, virtualMs: now(), realMs: realNow(), simSeconds: +warp.simSeconds.toFixed(2), realSeconds: +warp.realSeconds.toFixed(2) });
pt.realNow = realNow;
/** Resolves after `n` drawn frames. */
pt.frames = (n = 1) => new Promise((done) => { const step = () => (--n <= 0 ? done() : realRaf(step)); realRaf(step); });

// ------------------------------------------------------------------ the gamepad
const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false }));
const pad = { id: 'Fog City playthrough bot (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons, vibrationActuator: null };
const padState = { on: false, polls: 0 };
function setPad(shape) {
  pad.axes = [shape.axes?.[0] ?? 0, shape.axes?.[1] ?? 0, shape.axes?.[2] ?? 0, shape.axes?.[3] ?? 0];
  for (let i = 0; i < buttons.length; i++) {
    const v = shape.buttons?.[i] ?? 0;
    buttons[i] = { value: v, pressed: v > .5, touched: v > 0 };
  }
  pad.timestamp++;
}
const realGetGamepads = navigator.getGamepads?.bind(navigator);
try {
  // (on the prototype and writable, as a browser has it: a screen that hides the pads with
  // `navigator.getGamepads = () => []` and gives them back with `delete` (progress/garage-view.js) then works)
  Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, writable: true, value: () => {
    if (!padState.on) return realGetGamepads ? realGetGamepads() : [];
    padState.polls++;
    try { bot.poll(); } catch (error) { bot.error = String(error?.stack ?? error); padState.on = false; }
    // (pt.padHidden: the bot still plays, but the game sees no pad: a touch or keyboard player's page)
    return pt.padHidden ? [null, null, null, null] : [pad, null, null, null];
  } });
} catch (error) { pt.notes.push('gamepad: ' + error.message); }

/** A key as a player presses it: down, and up a moment later (keys that act once: f, e, r, t, l, escape ...). */
pt.key = (key, holdMs = 60) => {
  const init = { key, bubbles: true, cancelable: true };
  (document.getElementById('world') ?? document.body).dispatchEvent(new KeyboardEvent('keydown', init));
  realSetTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', init)), holdMs);
};

// ------------------------------------------------------------------ the bot
const NEUTRAL = { axes: [0, 0, 0, 0], buttons: {} };
const WATCH_MS = 300; // the watch looks at the game this often (virtual time) when the bot is not driving
const bot = (pt.bot = {
  skill: { ...SKILLS.average }, profile: 'average', random: seeded(1),
  goal: { kind: 'idle' }, error: null,
  input: null, info: null, lastLook: -1e9, lastWatch: -1e9, looks: 0,
  stuck: createStuck(), backing: 0, backSteer: 0, backoffs: [], recovers: [], pullOuts: [], wobble: 0,
  offset: 0, plan: null, queueWait: 0, queueSeen: -1e9, jam: null, pushUntil: -1e9,
  taps: new Map(), letGo: false,
  /** Called on every poll of the pad (the game polls once a simulation step). */
  poll() {
    // (the game also reads the pad outside its simulation steps: while the clock is held no game time passes,
    // so the bot does not look, and its stuck watch does not count time that did not pass)
    if (warp.on && warp.hold) return;
    for (const [button, press] of bot.taps) if (!pressHeld(press, warp.frames, warp.on)) { bot.taps.delete(button); bot.letGo = true; }
    const driving = bot.goal.kind !== 'idle';
    if (driving && (padState.polls - bot.lastLook >= bot.skill.react || !bot.input)) {
      // One look every `react` polls; the pad holds between looks.
      bot.lastLook = padState.polls;
      const i = bot.read();
      if (i) { bot.input = think(i, game()); show(bot.input, i); }
    } else if (!driving) {
      if (bot.input) { bot.input = null; show(null, null); }
      if (now() - bot.lastWatch >= WATCH_MS) bot.read();
    }
    // (a scenario's own input on top of the driver's, every poll: keys held for the driver's input, page files)
    if (pt.inputHook) show(pt.inputHook(driving ? bot.input : null, bot.info, padState.polls), bot.info);
    else if (bot.taps.size || bot.letGo) show(bot.input, bot.info);
    bot.letGo = false;
  },
  /** Read the game once, and let the watch see it. */
  read() {
    const w = game();
    if (!w) return null;
    const i = w.info();
    bot.info = i;
    bot.looks++;
    bot.lastWatch = now();
    watch(i);
    return i;
  },
});
/**
 * Whether the driver presses Rocket now: one is loaded and a rival who is still racing is ahead of his nose. The rockets
 * that went are counted from the launcher (bot.rockets, in the record of a race). A press of a second that fires nothing
 * is a finding: the button, the key or the pad did not reach the game.
 */
function fires(i, w, skill) {
  const info = w.rockets?.info?.(), l = info?.armed ? info.launcher : null;
  if (bot.rockets?.race !== i.race.raceId) bot.rockets = { race: i.race.raceId, fired: 0, rounds: l?.rounds ?? 0, last: -Infinity, asked: null, lost: false };
  const seen = bot.rockets;
  if (!l || i.race.phase !== 'racing') { seen.asked = null; return false; }
  if (l.rounds < seen.rounds) { seen.fired += seen.rounds - l.rounds; seen.last = i.simTick; seen.asked = null; }
  seen.rounds = l.rounds;
  const f = i.race.field, dax = i.race.dax, away = new Set([...(f.out ?? []).map((o) => o.key), ...Object.keys(f.crossed ?? {}), ...(!dax || dax.out || dax.gone ? ['race:dax'] : [])]);
  const rivals = [{ key: 'race:dax', ...dax?.pose }, ...(f.cars ?? [])].filter((q) => !away.has(q.key));
  // (one at a time: he looks where the last one goes)
  const go = Boolean(skill.rockets && l.ready && i.simTick - seen.last > .75 * HZ && !i.suspension?.tumble && rocketTarget(i.car, rivals));
  if (!go) seen.asked = null;
  else if (seen.asked === null) seen.asked = i.simTick;
  else if (i.simTick - seen.asked > HZ && !seen.lost) { seen.lost = true; finding('rocket-lost', i, { rounds: l.rounds, seconds: 1 }); }
  return go;
}
/** Put an input on the pad (with any taps still held). */
function show(input, i) {
  // (pt.sink(input, info): a scenario's own hands take the bot's input, as touches for example; the pad rests)
  if (pt.sink) { try { pt.sink(input, i); } catch (error) { bot.error = String(error?.stack ?? error); } input = null; }
  const shape = !input || input.pad === null ? { axes: [0, 0, 0, 0], buttons: {} }
    : input.pad ? { axes: [...(input.pad.axes ?? [0, 0, 0, 0])], buttons: { ...(input.pad.buttons ?? {}) } }
      : toPad(input, Boolean(i?.race?.raceTune), i?.car?.speed ?? 0);
  for (const button of bot.taps.keys()) shape.buttons[button] = 1;
  setPad(shape);
}
/** The pad for an input: on foot the left stick walks (x turns, y forward) and R3 runs; in a car, bot-core's padFor. */
function toPad(input, race, speed) {
  if (input.foot) return { axes: [input.steer === 0 ? 0 : Math.sign(input.steer) * (.1 + .9 * Math.abs(input.steer)), -(input.forward ?? 0), 0, 0], buttons: { 11: input.run ? 1 : 0 } };
  return padFor(input, race, speed);
}

/** The path the goal follows, as path(d): the pose d metres ahead of the car on it. null when there is none. */
function pathFor(i, w) {
  const g = bot.goal;
  if (g.kind === 'race') {
    const s = i.race.player.best, lane = g.lane ?? 0;
    return (d) => w.raceTest({ routeAt: [s + d, lane] });
  }
  if (g.kind === 'route') {
    if (typeof w.routeAt !== 'function') return null;
    const s = i.routeMetres;
    return (d) => w.routeAt(s + d);
  }
  if (g.kind === 'points') {
    // A list of points [[x, z], ...]: the pose `d` metres past the car's nearest point on it.
    const pts = g.points;
    let best = 0, bestD = Infinity;
    for (let k = Math.max(0, (g.at ?? 0) - 2); k < Math.min(pts.length, (g.at ?? 0) + 12); k++) {
      const d = Math.hypot(pts[k][0] - i.car.x, pts[k][1] - i.car.z);
      if (d < bestD) { bestD = d; best = k; }
    }
    g.at = best;
    // (the metres left to the end of the points: a stop at the end is that far along the path, not as the crow flies)
    let left = Math.hypot(pts[best][0] - i.car.x, pts[best][1] - i.car.z);
    for (let k = best; k + 1 < pts.length; k++) left += Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
    g.left = left;
    return (d) => {
      let k = best, left = d;
      while (k + 1 < pts.length) {
        const seg = Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
        if (left <= seg) break;
        left -= seg; k++;
      }
      const a = pts[k], b = pts[Math.min(pts.length - 1, k + 1)];
      const seg = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = clamp(left / seg, 0, 1);
      const heading = k + 1 < pts.length ? Math.atan2(b[0] - a[0], -(b[1] - a[1])) : (pts.length > 1 ? Math.atan2(a[0] - pts[k - 1][0], -(a[1] - pts[k - 1][1])) : i.car.heading);
      return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, heading };
    };
  }
  return null;
}

/** The things in the bot's way: street traffic, parked and kerb cars, streetcars, people, and in a race the other racers. */
function othersNear(i, w, reach) {
  const out = [], c = i.car, far = reach + 8;
  const near = w.vehiclesNear(c.x, c.z, far);
  for (const v of near.traffic) out.push({ id: v.id, kind: 'traffic', x: v.x, z: v.z, heading: v.heading, speed: v.speed, r: v.halfWidth });
  for (const v of near.parked) out.push({ id: v.id, kind: 'parked', x: v.x, z: v.z, heading: v.heading, speed: 0, r: v.halfWidth });
  for (const v of near.kerb) out.push({ id: v.id, kind: 'kerb', x: v.x, z: v.z, heading: v.heading, speed: 0, r: v.halfWidth });
  // (the cars the player left: the taxi parked while the player drives a won car or a sports car, and the strays,
  // cars left after the start or set down by the taxi. The game's car hits them; the bot drove into the taxi in
  // front of a won car three times, every night, and pressed R.)
  for (const v of near.strays ?? []) out.push({ id: v.id, kind: 'parked', x: v.x, z: v.z, heading: v.heading, speed: 0, r: v.halfWidth });
  const taxi = i.taxiParked, racing = i.race && ['racing', 'countdown', 'grid'].includes(i.race.phase);
  if (taxi && !racing && Math.hypot(taxi.x - c.x, taxi.z - c.z) < far) out.push({ id: 'taxi-parked', kind: 'parked', x: taxi.x, z: taxi.z, heading: taxi.heading, speed: 0, r: 1 });
  for (const v of [...near.streetcars, ...near.cablecars]) if (Math.hypot(v.x - c.x, v.z - c.z) < far + 10) out.push({ id: v.id, kind: 'rail', x: v.x, z: v.z, heading: v.heading, speed: v.v ?? 0, r: 1.4, len: 8 });
  for (const p of i.pedestrians?.closest ?? []) if (Math.hypot(p.x - c.x, p.z - c.z) < far) out.push({ id: p.id, kind: 'person', x: p.x, z: p.z, heading: p.heading ?? 0, speed: p.speed ?? 0, r: .45, len: .45 });
  if (i.race && ['racing', 'countdown', 'grid'].includes(i.race.phase)) {
    // (a car that a rocket or a crash took from its driver lies where it stopped, field.out: a wreck. What runs into
    // it moves it, so a driver with no way round pushes it aside.)
    const wrecks = new Set((i.race.field.out ?? []).map((o) => o.key));
    for (const r of i.race.field.cars) if (Math.hypot(r.x - c.x, r.z - c.z) < far) out.push({ id: r.key, ...(wrecks.has(r.key) ? { kind: 'wreck', push: 7 } : { kind: 'rival' }), x: r.x, z: r.z, heading: r.heading, speed: r.v, r: 1 });
    const d = i.race.dax;
    if (d && !d.gone && Math.hypot(d.pose.x - c.x, d.pose.z - c.z) < far) out.push({ id: 'dax', kind: 'rival', x: d.pose.x, z: d.pose.z, heading: d.pose.heading, speed: d.v, r: 1 });
  }
  return out;
}

function think(i, w) {
  const g = bot.goal, c = i.car, skill = bot.skill, tick = i.simTick, dt = skill.react * DT;
  if (g.kind === 'brake') return { throttle: 0, brake: g.force ?? 1, steer: 0, hold: true };
  if (g.kind === 'walk') return walkInput(i, g);
  if (pt.goals[g.kind]) return pt.goals[g.kind](i, w, bot) ?? { pad: null };
  // The rider of a booked ride walks up to the door or climbs in where the car stands, also some meters short of the
  // stop: stand still until they sit, as the line on the screen asks ("Passenger boarding · stay stopped").
  if (g.stop && i.phase === 'pickup' && ['approaching', 'boarding'].includes(i.passenger?.state) && Math.abs(c.speed) < 1.1) {
    bot.backing = 0; bot.stuck = createStuck();
    return { throttle: 0, brake: 1, steer: 0, hold: true, arrived: true, limit: 0, offset: bot.offset, why: 'the rider gets in' };
  }
  // A mission holds the car while its first card stands, while its guest gets in and at its result: a player waits, and is not stuck.
  if (globalThis.__fogMissions?.holds?.()) {
    bot.backing = 0; bot.stuck = createStuck();
    return { throttle: 0, brake: 1, steer: 0, hold: true, limit: 0, offset: bot.offset, why: 'a mission holds the car' };
  }
  const path = pathFor(i, w);
  if (!path) { bot.error = 'no path for goal ' + g.kind; return { throttle: 0, brake: 1, steer: 0 }; }
  const racing = g.kind === 'race';
  if (racing && i.race.phase !== 'racing') return { throttle: g.launch && i.race.phase === 'countdown' ? 1 : 0, brake: 0, steer: 0 };
  const top = g.top ?? (racing ? skill.raceTop : skill.top);
  bot.wobble = bot.wobble * .8 + (bot.random() * 2 - 1) * skill.wobble;
  const v = Math.abs(c.speed);
  // The road ahead in the path's own frame: what stands or moves on it, and the room the street has to the sides.
  const here = path(0), reach = clamp(14 + 2.4 * v, 16, 70);
  const carLat = here ? (c.x - here.x) * Math.cos(here.heading) + (c.z - here.z) * Math.sin(here.heading) : 0;
  let things = alongPath(path, othersNear(i, w, reach + 45), reach + 45);
  let min = racing ? -4 : -2.5, max = racing ? 4 : 2.5;
  if (here && Number.isFinite(here.width)) { // (the path is the lane's middle, `lane` m right of the street's)
    min = Math.min(0, -(here.width / 2 - 1.2) - (here.lane ?? 0));
    max = Math.max(0, here.width / 2 - 1.2 - (here.lane ?? 0));
  }
  // A queue of standing traffic in the bot's own lane: it waits behind it for its patience, then pulls out.
  const standing = things.filter((t) => t.kind === 'traffic' && t.same && Math.hypot(t.va, t.vl) < .6 && t.along > 0 && t.along < reach && Math.abs(t.lat - carLat) < 2.4);
  if (standing.length) {
    bot.queueSeen = tick;
    if (bot.queueWait < skill.patience) for (const t of standing) t.queue = true;
  } else if (tick - bot.queueSeen > 3 * HZ) bot.queueWait = 0;
  // (a jam of a minute: the bot pushes on as a player who has had enough does)
  if (tick < bot.pushUntil) things = [];
  // (far off the path, or out past the street's sides: on a sidewalk, in the parked row, back from an overshot
  // turn. The path's frame says nothing there about what stands round the car: a parked car beside it is in its
  // line 20 m to the side of the path. What stands in front of its own nose counts then.)
  const off = here ? Math.hypot(c.x - here.x, c.z - here.z) : 0;
  const astray = off > OFF_PATH_M || carLat < min - 2.5 || carLat > max + 2.5;
  // (it has stood here for 5 s: the jam's own count, below)
  const waited = bot.jam?.t > 5 && Math.hypot(c.x - bot.jam.x, c.z - bot.jam.z) < 12;
  const plan = astray ? nosePlan(c, tick < bot.pushUntil ? [] : othersNear(i, w, 40), { top, brake: skill.brake, creepPeople: waited })
    : planAround(c, things, { base: g.offset ?? 0, now: bot.offset, carLat, min, max, top, brake: skill.brake, passes: skill.passes || racing, reach });
  bot.offset = plan.offset;
  bot.plan = plan;
  if (v < 1 && plan.cap < 1 && plan.lead) {
    if (plan.why === 'in a queue') bot.queueWait += dt;
    if (!bot.jam || Math.hypot(c.x - bot.jam.x, c.z - bot.jam.z) > 30) bot.jam = { x: c.x, z: c.z, t: 0, fired: false };
    bot.jam.t += dt;
    if (bot.jam.t > 60 && !bot.jam.fired) {
      bot.jam.fired = true;
      finding('traffic-jam', i, { seconds: 60, why: plan.why, lead: plan.lead, goal: g.kind });
      bot.pushUntil = tick + 6 * HZ;
    }
  }
  let stop = null;
  if (g.stop) {
    stop = { ...g.stop };
    if (g.kind === 'route' && Number.isFinite(g.stop.s)) stop.along = g.stop.s - i.routeMetres;
    if (g.kind === 'points' && g.left > 40) stop.along = g.left;
  }
  const d = driveInput(c, path, { ...skill, top: plan.cap }, { top: plan.cap, offset: plan.offset, stop, noise: bot.wobble, turn: PT_OPTIONS.turn });
  const input = { throttle: d.throttle, brake: d.brake, reverse: d.reverse, steer: d.steer, arrived: d.arrived, limit: +d.limit.toFixed(1), hold: d.limit === 0, offset: plan.offset, why: plan.why };
  // The boost (A), as a player holds Shift for all the pull the cab has: when the goal asks for it, with the
  // gas full down and the car still short of the speed the bot wants (a climb to a crest, a run at a jump).
  if (g.kickdown && !racing) input.kickdown = d.throttle >= .95 && d.limit > v + 1;
  // Race buttons: a boost on a straight when a pip is ready, a drift through a tight bend (experts).
  if (racing && i.race.raceTune) {
    const ahead = path(60), bend = ahead ? Math.abs(wrap(ahead.heading - c.heading)) : 0;
    input.boost = Boolean(skill.boost && i.race.m3.boost.pips >= 1 && !i.race.m3.boost.firing && bend < .12 && v > 14 && d.limit > v + 4 && plan.free && !plan.lead);
    const near = path(26), turn = near ? Math.abs(wrap(near.heading - c.heading)) : 0;
    input.drift = Boolean(skill.drift && v > 15 && turn > .7);
    input.rocket = pt.plainHands ? false : fires(i, w, skill); // (pad.page.js pt.plain: the scenario presses the button itself)
  }
  // Pulling out from behind a parked car close in front (a won car set down behind the taxi): with too little room
  // to steer out round it, back up straight first, as a player does, twice at most in half a minute.
  if (!racing && plan.why === 'going round' && v < 1 && ['parked', 'kerb'].includes(plan.lead?.kind) && bot.backing <= 0 && !d.reverse) {
    const shift = Math.abs(plan.offset - carLat), needs = 2 * Math.sqrt(4.5 * shift), room = plan.lead.along - 4.6;
    bot.pullOuts = bot.pullOuts.filter((t) => tick - t < 30 * HZ);
    if (room < needs && bot.pullOuts.length < 2) {
      bot.pullOuts.push(tick);
      bot.backing = Math.round(1.7 * HZ / skill.react);
      bot.backSteer = 0;
    }
  }
  // Stuck: the gas is down and the car stands. Back off, steering away; after three tries in half a minute, press R.
  const want = d.limit > 1.5 && !d.arrived && !d.reverse;
  const s = stepStuck(bot.stuck, { want: want && bot.backing <= 0, speed: c.speed, x: c.x, z: c.z, dt });
  bot.stuck = s.state;
  if (s.event === 'stuck') {
    bot.backoffs = bot.backoffs.filter((t) => tick - t < 30 * HZ);
    bot.backoffs.push(tick);
    const contact = i.lastContact && tick - i.lastContact.tick < 4 * HZ ? { key: i.lastContact.key, x: +i.lastContact.x.toFixed(1), z: +i.lastContact.z.toFixed(1) } : null;
    finding('stuck', i, { tries: bot.backoffs.length, contact, plan: { why: plan.why, offset: plan.offset, lead: plan.lead }, goal: g.kind });
    if (bot.backoffs.length >= 3) {
      bot.backoffs = [];
      bot.recovers = bot.recovers.filter((t) => tick - t < 90 * HZ);
      bot.recovers.push(tick);
      finding(bot.recovers.length >= 3 ? 'softlock' : 'reset-pressed', i, { resets: bot.recovers.length, goal: g.kind });
      quiet.moved = tick + 2 * HZ; // (the jump that R makes is the bot's own)
      if (pt.onReset) pt.onReset(i); else pt.key('r'); // (pt.onReset: a player without an R key resets as that player can)
    } else {
      // (backing with the wheel turned the other way swings the nose to the side the bot wants to go)
      bot.backing = Math.round(1.7 * HZ / skill.react);
      bot.backSteer = d.steer >= 0 ? -1 : 1;
    }
  }
  if (bot.backing > 0) {
    bot.backing--;
    if (bot.backing === 0) bot.stuck = createStuck();
    return { throttle: 0, brake: 0, reverse: .7, steer: bot.backSteer * .8, backing: true };
  }
  return input;
}

/** On foot: toward goal.to { x, z }, at a run when `run`. The game reads the left stick: x turns, y forward. */
function walkInput(i, g) {
  const p = i.onFoot;
  if (!p || !g.to) return { throttle: 0, brake: 0, steer: 0, foot: true };
  const bearing = Math.atan2(g.to.x - p.x, -(g.to.z - p.z)), error = wrap(bearing - p.heading);
  const dist = Math.hypot(g.to.x - p.x, g.to.z - p.z);
  return { foot: true, steer: clamp(error * 1.6, -1, 1), forward: dist < (g.within ?? 1.2) ? 0 : Math.abs(error) > 1.2 ? .2 : 1, run: Boolean(g.run), arrived: dist < (g.within ?? 1.2) };
}
pt.setGoal = (goal) => { bot.goal = goal ?? { kind: 'idle' }; bot.input = null; bot.lastLook = -1e9; bot.offset = bot.goal.offset ?? 0; bot.plan = null; bot.backing = 0; bot.stuck = createStuck(); bot.error = null; padState.on = true;
  // (idle: the pad lets go now; poll() lets go only of an input it still holds, and the line above dropped it)
  if (bot.goal.kind === 'idle') show(null, null);
  return true; };
pt.setSkill = (profile, seed = 1) => { bot.random = seeded(seed); bot.profile = profile; bot.skill = varySkill(SKILLS[profile] ?? SKILLS.average, bot.random); bot.skill.react = (SKILLS[profile] ?? SKILLS.average).react; return bot.skill; };
/** The controller is plugged in or taken away. The page hears of it as from a browser, which names a controller only after its first button. */
pt.padOn = (on) => {
  const was = padState.on;
  padState.on = Boolean(on);
  if (!on) setPad(NEUTRAL);
  if (was !== padState.on) dispatchEvent(new Event(on ? 'gamepadconnected' : 'gamepaddisconnected'));
  return padState.on;
};
/** One button of the pad pressed for `polls` polls, and for one whole frame at least (a tap: 0 horn, 1 use, 2 fare, 3 jump, 4 grab, 9 menu). */
pt.tap = (button, polls = 8) => { pt.padOn(true); bot.taps.set(button, pressFor(polls, warp.frames)); return true; };
/** No finding of `type` for the next `seconds` of game time (a jump the scenario makes itself). */
pt.quiet = (type, seconds = 3) => { quiet[type] = (bot.info?.simTick ?? 0) + seconds * HZ; return true; };
pt.status = () => ({ goal: bot.goal.kind, input: bot.input, plan: bot.plan, error: bot.error, looks: bot.looks, polls: padState.polls, backoffs: bot.backoffs.length, recovers: bot.recovers.length, findings: pt.findings.length });

// ------------------------------------------------------------------ the watch
const quiet = {};
const seen = { tick: -1, x: 0, z: 0, y: 0, speed: 0, vehicle: null, mode: null, onFoot: false, phase: null, tripId: null, crash: 'driving', tumble: null, blasts: 0, blastAt: -1e9, lastTrace: -1e9,
  waitKind: null, waitSince: 0, waitFired: false, airSince: null, airFired: false, respawns: 0, help: false, receipt: null, raceId: null, lost: 0 };
function place(i) {
  const p = i.onFoot || i.car;
  return { x: +p.x.toFixed(1), z: +p.z.toFixed(1), y: +(p.y ?? 0).toFixed(1), heading: +(p.heading ?? 0).toFixed(2), street: document.getElementById('place')?.textContent ?? null };
}
/** What is round the car, nearest first: [kind, id, metres ahead, metres to the right, mph]. For the findings about a car that stands. */
function roundCar(i) {
  const c = i.car, fx = Math.sin(c.heading), fz = -Math.cos(c.heading);
  return othersNear(i, game(), 10).map((o) => {
    const dx = o.x - c.x, dz = o.z - c.z;
    return [o.kind, o.id, +(dx * fx + dz * fz).toFixed(1), +(dz * fx - dx * fz).toFixed(1), Math.round(Math.abs(o.speed) * 2.237)];
  }).sort((p, q) => Math.hypot(p[2], p[3]) - Math.hypot(q[2], q[3])).slice(0, 10);
}
const STANDS = new Set(['stuck', 'traffic-jam', 'race-help-offered', 'softlock']);
function finding(type, i, detail = {}) {
  if ((quiet[type] ?? -1) >= i.simTick) return null;
  if (STANDS.has(type) && !i.onFoot) detail = { ...detail, near: roundCar(i) };
  const f = { type, tick: i.simTick, t: +(i.simTick / HZ).toFixed(1), mode: i.mode, ...place(i), speed: +(i.car.speed || 0).toFixed(1), racePhase: i.race?.phase ?? null, farePhase: i.phase ?? null,
    routeMetres: Number.isFinite(i.routeMetres) ? Math.round(i.routeMetres) : null, step: pt.stepName ?? null, ...detail };
  pt.findings.push(f);
  return f;
}
pt.finding = (type, detail) => { const i = bot.info ?? game()?.info(); return i ? finding(type, i, detail) : null; };
function watch(i) {
  const c = i.car, tick = i.simTick;
  if (tick === seen.tick) return;
  const dt = seen.tick < 0 ? 0 : (tick - seen.tick) / HZ;
  const p = i.onFoot || c, onFoot = Boolean(i.onFoot);
  // A number that is not a number: the car has left the world.
  // (the game itself puts such a car back at a stand and counts it: lostNumbers)
  const whole = [c.x, c.z, c.y, c.speed, c.heading].every(Number.isFinite), lost = i.lostNumbers ?? 0;
  if (!whole || lost > seen.lost) {
    seen.lost = lost;
    pt.findings.push({ type: 'not-a-number', tick, t: +(tick / HZ).toFixed(1), mode: i.mode, x: +seen.x.toFixed(1), z: +seen.z.toFixed(1), y: +seen.y.toFixed(1), car: JSON.stringify(c), step: pt.stepName ?? null });
    seen.tick = tick;
    if (!whole) return;
  }
  // A jump across the map between two looks: a reset, a rescue, a respawn (the game's own, or the player's R).
  const moved = Math.hypot(p.x - seen.x, p.z - seen.z);
  const respawns = i.race?.m3?.respawns ?? 0;
  const crash = i.waterCrash?.phase ?? 'driving';
  // (further than its speed can take it in the time between the looks, with room for a hard launch)
  if (seen.tick >= 0 && dt > 0 && dt < 3 && seen.mode === i.mode && seen.onFoot === onFoot && seen.raceId === (i.race?.raceId ?? null) && seen.vehicle === i.vehicle
      && moved > 3 + Math.max(Math.abs(c.speed), seen.speed) * dt * 1.6 + 8 * dt * dt) {
    // (the last thing the car touched before the jump: what held it, when the game rescued a stuck car)
    // (a rescue clears the game's lastContact, so the one seen at the look before is used)
    const last = seen.contact, contact = last && tick - last.tick < 8 * HZ ? { key: last.key, x: +last.x.toFixed(1), z: +last.z.toFixed(1) } : null;
    finding('moved', i, { from: { x: +seen.x.toFixed(1), z: +seen.z.toFixed(1) }, metres: +moved.toFixed(1), contact, waitingFor: seen.waitKind ?? null, why: crash !== 'driving' || seen.crash !== 'driving' ? 'water' : respawns > seen.respawns ? 'race-respawn' : null });
  }
  if (i.lastContact) seen.contact = i.lastContact;
  // Water.
  if (crash !== 'driving' && seen.crash === 'driving') finding('water', i, {});
  seen.crash = crash;
  // Rolled over: past 60 degrees (a car that is thrown up and falls back on its wheels did not roll over), with what did it:
  // a rocket's blast, what the car touched in the half second before, a wall, or only the turn.
  const tumble = i.suspension?.tumble ?? null, blasts = i.race?.phase === 'racing' ? game()?.rockets?.info?.().playerHits ?? 0 : seen.blasts;
  if (blasts !== seen.blasts) { seen.blasts = blasts; seen.blastAt = tick; }
  if (tumble && !seen.tumble) {
    const last = i.lastContact && i.lastContact.tick >= seen.tick - HZ / 2 ? i.lastContact : null, wall = (c.sinceContact ?? HZ) < HZ / 2;
    seen.tumble = { by: tick - seen.blastAt < HZ / 2 ? 'rocket' : last?.key ?? (wall ? 'wall' : 'turn'), mph: Math.round(seen.speed * 2.237), closing: Math.round((last?.speed ?? (wall ? c.impactSpeed : 0) ?? 0) * 2.237) };
  } else if (!tumble) seen.tumble = null;
  if (tumble && !seen.tumble.told && Math.abs(tumble.angle) > Math.PI / 3) { const { by, mph, closing } = seen.tumble; seen.tumble.told = true; finding('rolled', i, { by, mph, closing }); }
  // Off the ground for a long time (falling through the world, or stuck on top of something).
  if (!onFoot && !c.grounded) {
    if (seen.airSince === null) { seen.airSince = tick; seen.airFired = false; }
    else if (!seen.airFired && tick - seen.airSince > 6 * HZ) { seen.airFired = true; finding('in-the-air', i, { seconds: 6 }); }
  } else seen.airSince = null;
  // The race's own help (the game saw the player stuck) and its respawns.
  const help = Boolean(i.race?.m3?.help?.offer);
  if (help && !seen.help) finding('race-help-offered', i, { plan: bot.plan && { why: bot.plan.why, offset: bot.plan.offset, cap: +bot.plan.cap.toFixed(1), lead: bot.plan.lead } });
  seen.help = help;
  if (respawns > seen.respawns) finding('race-respawn', i, { respawns });
  seen.respawns = respawns;
  // A race counts only when the player sees the game (main.js gameSeen): never while the loading photo stands in front of it.
  const hidden = Boolean(window.__fcCurtain) && !document.body.classList.contains('city-shown') && ['countdown', 'racing'].includes(i.race?.phase);
  if (hidden && !seen.raceHidden) finding('race-behind-photo', i);
  seen.raceHidden = hidden;
  // A fare that ended without pay.
  if (seen.tripId && ['pickup', 'drop'].includes(seen.phase) && (i.tripId !== seen.tripId || i.phase === 'expired' || !i.phase) && !i.lastReceipt) {
    finding('fare-ended-unpaid', i, { was: seen.phase, now: i.phase ?? null, trip: seen.tripId });
  }
  if (i.lastReceipt && i.lastReceipt !== seen.receipt && i.lastReceipt.depleted) finding('fare-paid-nothing', i, { receipt: i.lastReceipt });
  // (the game lets a receipt go at the next booking, and somebody who waves at the stop is booked at once: `paid` stays for the runner)
  if (i.lastReceipt && i.lastReceipt !== seen.receipt) pt.paid = { tripId: i.tripId ?? seen.tripId, ...i.lastReceipt };
  if (i.lastReceipt) seen.receipt = i.lastReceipt;
  // Waiting on one thing for a long time (a light that does not change, traffic that does not move).
  if (i.waitingFor !== seen.waitKind) { seen.waitKind = i.waitingFor; seen.waitSince = tick; seen.waitFired = false; }
  else if (i.waitingFor && !seen.waitFired && tick - seen.waitSince > 75 * HZ) { seen.waitFired = true; finding('long-wait', i, { for: i.waitingFor, seconds: 75 }); }
  // The shift's card came up over a fare: a rider waits at the curb for this taxi, or is on board. (The game
  // puts the card's kind on <body>. A fare that starts under a card that is already up is the player's own
  // choice, or the ride along's next fare: not this finding.)
  const shiftCard = document.body.classList.contains('sticky-shift-card');
  if (shiftCard && !seen.shiftCard && (i.phase === 'pickup' || i.phase === 'drop')) finding('card-over-fare', i, { trip: i.tripId ?? null, rider: i.passenger?.state ?? null });
  seen.shiftCard = shiftCard;
  // A shift that ends on the move, with a fare ahead or in Ride along has no card: its total is a note of a few
  // seconds, and the next fare is in a new shift at once. The last such total stays here for the runner, with
  // the meter at that moment (`seen.shift` is the shift a second or less before it).
  const note = document.getElementById('sticky-finish-note');
  if (note && note !== seen.note) {
    const total = shiftTotal(note.querySelector('b')?.textContent ?? '', note.querySelector('span')?.textContent ?? '');
    if (total) pt.shiftTotal = { n: (pt.shiftTotal?.n ?? 0) + 1, ...total, t: seen.shift?.t ?? null, gaveUp: seen.shift?.gaveUp ?? 0, meterCents: withoutLoopPay(i.earnings, loopPay)?.cents ?? null, rides: i.earnings?.rides ?? null, tick, mode: i.mode, phase: i.phase ?? null };
  }
  seen.note = note;
  // The trace: a point a second ([tick, x, z, speed, 0 driving | 1 ride along | 2 on foot]).
  if (tick - seen.lastTrace >= HZ) {
    seen.lastTrace = tick;
    pt.trace.push([tick, +p.x.toFixed(1), +p.z.toFixed(1), +c.speed.toFixed(1), onFoot ? 2 : i.mode === 'tour' ? 1 : 0]);
    // (the words that another panel lies on in this second: screen.page.js)
    for (const words of screenWatch.covered()) pt.covered.push({ ...words, step: pt.stepName ?? null });
    const k = globalThis.__sticky?.info();
    if (k?.shift.on) seen.shift = { t: k.shift.t, gaveUp: k.gaveUp };
  }
  Object.assign(seen, { tick, x: p.x, z: p.z, y: p.y ?? 0, speed: onFoot ? 8 : Math.abs(c.speed), vehicle: i.vehicle, mode: i.mode, onFoot, phase: i.phase ?? null, tripId: i.tripId ?? null, raceId: i.race?.raceId ?? null });
}
/** The trace's new points since the last call (the runner keeps them). */
pt.takeTrace = () => pt.trace.splice(0);
/** The covered words since the last call: one entry for each second and pair of panels. */
pt.takeCovered = () => pt.covered.splice(0);
/** The findings since the last call. */
pt.takeFindings = () => pt.findings.splice(0);

/** What the game's loops paid on this page (bot-core.mjs withoutLoopPay). */
const loopPay = new Map();
/** A small view of the game for the runner (info() is 50 KB: this is what a scenario reads between steps). */
pt.view = () => {
  const w = game();
  if (!w) return { ready: false, status: window.__waterfrontStatus?.() ?? null, failure: window.__waterfrontFailure ?? null };
  const i = w.info(), r = i.race, dialog = document.getElementById('game-recovery');
  return {
    ready: true, shown: !window.__fcCurtain || document.body.classList.contains('city-shown'), tick: i.simTick, t: +(i.simTick / HZ).toFixed(2), mode: i.mode, weather: i.weather, vehicle: i.vehicle,
    car: { x: i.car.x, z: i.car.z, y: i.car.y, heading: i.car.heading, speed: i.car.speed, grounded: i.car.grounded, hits: i.car.hits, personBumps: i.car.personBumps },
    onFoot: i.onFoot ? { x: i.onFoot.x, z: i.onFoot.z, y: i.onFoot.y, heading: i.onFoot.heading } : null,
    route: { s: i.routeMetres, length: i.routeLength, cross: i.crossTrack }, waitingFor: i.waitingFor, finished: i.finished,
    fare: { phase: i.phase ?? null, tripId: i.tripId ?? null, quote: i.fareQuote ?? null, value: i.fareValue ?? null, left: i.remaining ?? null, hold: i.hold ?? null, target: i.target ?? null,
      booking: i.booking && { pickup: i.booking.pickup, drop: i.booking.drop, pickupPoint: i.booking.pickupPoint, dropPoint: i.booking.dropPoint }, passenger: i.passenger?.state ?? null },
    earnings: withoutLoopPay(i.earnings, loopPay), receipt: i.lastReceipt, paid: pt.paid ?? null,
    race: { phase: r.phase, course: r.course.id, level: r.course.level ?? 0, finish: r.course.finish, s: r.player.best, seconds: r.raceSeconds, races: r.races, wins: r.wins, losses: r.losses, winner: r.winner, how: r.how,
      result: r.field.result, order: r.field.order, respawns: r.m3.respawns, rockets: bot.rockets?.fired ?? 0, help: Boolean(r.m3.help?.offer), tune: Boolean(r.raceTune), locked: r.locked, brakesHeld: r.brakesHeld, notice: r.notice, banner: r.banner,
      worldHold: r.worldHold, views: r.field.views?.length ?? 0, viewsLoaded: (r.field.views ?? []).filter((v) => v.loaded).length, menu: r.field.menu, deltaCents: r.deltaCents },
    autopilot: i.autopilot, autopilotEnded: i.autopilotEnded, waterCrash: i.waterCrash?.phase ?? null,
    cityLoad: { settled: i.cityLoad.settled, tiles: i.cityLoad.drawn.length, missing: i.cityLoad.landmarksMissing },
    dialog: dialog?.open ? document.getElementById('recovery-message')?.textContent ?? 'open' : null, failure: window.__waterfrontFailure ?? null,
    menuOpen: !document.getElementById('options')?.hidden, hasRouteAt: typeof w.routeAt === 'function',
    sticky: (() => { const k = globalThis.__sticky?.info(); return k ? { shift: { on: k.shift.on, done: k.shift.done, t: k.shift.t, fares: k.shift.fares, cents: k.shift.cents, multiplier: k.shift.multiplier }, card: k.card, total: pt.shiftTotal ?? null, stalls: k.stalls, gaveUp: k.gaveUp, marker: k.marker, raceButton: k.raceButton } : null; })(),
    hail: i.hail ? { x: i.hail.stop?.x ?? null, z: i.hail.stop?.z ?? null } : null,
    memory: { geometries: i.memory?.geometries ?? null, textures: i.memory?.textures ?? null, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
      heapLimitMB: performance.memory ? Math.round(performance.memory.jsHeapSizeLimit / 1048576) : null, tiles: i.cityLoad.drawn.length },
    bot: pt.status(), clock: pt.clock(),
    extra: Object.fromEntries(Object.entries(pt.views).map(([name, read]) => { try { return [name, read(i, w)]; } catch (error) { return [name, { error: String(error?.message ?? error) }]; } })),
  };
};
