// The game's playground on the drive (core/playground.mjs), held to the game's own page module,
// waterfront/playground/index.js attachPlayground, run untouched on a stand-in page
// (game-playground.mjs) over the game's whole city, beside the drive core tick by tick: the
// markers, the offer at the edge, the 3, 2, 1 with what to do, the run, its clock, words and
// target, X held down to stop, the result, the medal, the best kept on the device and the card
// that goes by itself, and every event the page emits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore } from '../core/drive-core.mjs';
import { createBridge } from '../core/bridge.mjs';
import { PLAYGROUND_PHASES, PLAYGROUND_WORDS, PLAYGROUND, heldChallenges } from '../core/playground.mjs';
import { ALL_CHALLENGES, KINDS, RULES, resolveChallenge } from '../../waterfront/playground/challenges.mjs';
import { STORE_KEY } from '../../waterfront/playground/bests.mjs';
import { roadGround } from '../../waterfront/crossings/streets.mjs';
import { makeRoute } from '../../waterfront/route.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { sliceText, slice, city } from './traffic-city.mjs';
import { gamePlayground } from './game-playground.mjs';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const HELD = ['tt-ferry-pier39', 'trap-embarcadero', 'tt-pier39-ghirardelli'];
const WALL = Date.UTC(2026, 11, 17, 12);

/** The game's page beside a new drive core. */
async function side() {
  const { world, roads } = await city;
  const core = createDriveCore(sliceText);
  core.playgroundClock(WALL);
  const page = gamePlayground(() => core.playgroundSeen()?.look ?? { mode: 'intro', car: null }, { world, roads, ground: (x, z) => roadGround(world, x, z) });
  const kept = [], gameEvents = [], coreEvents = [];
  page.api.on((e) => gameEvents.push(e));
  let ticks = 0, padX = false;
  /** What both have now: index.js's state() and the words it shows, as the core says them and as the page wrote them. */
  const both = () => {
    const a = core.playgroundState(), b = page.api.state();
    const plain = (s) => ({ phase: s.phase, id: s.id, t: s.t, hud: s.hud, last: s.last, dismissed: s.dismissed,
      bests: Object.fromEntries(Object.entries(s.bests).map(([id, best]) => [id, { ...best, at: null }])) });
    return { core: plain(a), game: plain(b), text: core.playgroundText() };
  };
  /**
   * One tick of the core with `raw` (or the assisted driver's `assist`), then the page's frame with
   * the camera where the core's playground looked. `pad`: new presses of the controller's A, B and X
   * in main.js's frame of this tick (index.js padCard, before the car takes them); both must take
   * them alike. Returns both's state and words, and what the pad press did on each side.
   */
  function tick(raw, assist = null, pad = null) {
    let took = null;
    core.playgroundPadX(padX);
    if (pad) took = { core: core.playgroundPad(Boolean(pad.a), Boolean(pad.b), Boolean(pad.x), Boolean(pad.driving)), game: null };
    if (assist) core.stepAssist(assist); else core.step(raw);
    for (const e of core.takeEvents()) {
      if (e.type === 'store' && e.key === STORE_KEY) kept.push(e.text);
      if (e.type === 'playground') { const { type, what, ...rest } = e; void type; coreEvents.push({ type: what, ...rest }); }
    }
    const seen = core.playgroundSeen();
    page.frame(seen.ms, { x: seen.view.x, y: core.frame().y + 1.5, z: seen.view.z, fx: seen.view.fx, fz: seen.view.fz }, pad ? () => { took.game = page.api.padCard(pad); } : null);
    ticks++;
    const now = both();
    assert.deepEqual(now.core, now.game, `tick ${ticks}`);
    assert.deepEqual(coreEvents, gameEvents, `events, tick ${ticks}`);
    if (took) assert.equal(took.core, took.game, `pad, tick ${ticks}`);
    words(now.text, seen);
    return { ...now, took };
  }
  /** The core's words are the page's: the offer, the card, the run box, the arrow, the count, the hold and the toast. */
  function words(text, seen) {
    const device = page.device();
    const named = (word, [key, button]) => { const n = device === 'touch' ? '' : (device === 'pad' ? button : key) ?? ''; return n ? word + ' · ' + n : word; };
    const kbd = ([key, button]) => (device === 'touch' ? '' : (device === 'pad' ? button : key) ?? '');
    assert.deepEqual(page.count(), text.count ? { text: text.count.text, task: text.count.task === null ? null : text.count.keys ? named(text.count.task, text.count.keys) : text.count.task } : null, `count, tick ${ticks}`);
    assert.equal(text.toast, page.toast(), `toast, tick ${ticks}`);
    assert.deepEqual(page.hold(), text.hold, `hold, tick ${ticks}`);
    const o = text.offer;
    assert.deepEqual(page.offer(), o ? { name: o.name, goal: o.goal, goalHidden: o.rolls, key: named(o.play, o.keys), colour: o.colour } : null, `offer, tick ${ticks}`);
    const card = page.card();
    if (!text.card) assert.equal(card, null, `card, tick ${ticks}`);
    else {
      const c = text.card, want = [c.kick];
      if (c.score !== undefined) {
        want.push(c.score);
        if (c.medal) want.push(c.medal, ''); else want.push(c.noMedal);
        if (c.newBest) want.push(PLAYGROUND_WORDS.newBest);
        want.push(c.detail, c.best);
      } else { want.push(c.title); if (c.detail) want.push(c.detail); }
      want.push(c.buttons[0] + kbd(c.keys[0]) + c.buttons[1] + kbd(c.keys[1]));
      assert.equal(card.result, true);
      assert.equal(card.colour, KINDS[c.kind].colour);
      assert.deepEqual(card.parts.map((p) => p.text), want, `result card, tick ${ticks}`);
    }
    const box = page.runBox();
    if (!text.run) assert.equal(box, null, `run box, tick ${ticks}`);
    else {
      const r = text.run;
      assert.deepEqual(box, { clock: r.clock, urgent: r.urgent, lines: r.lines.join('\n'), meter: r.meter ? { label: r.meter.label, width: r.meter.value + '%', hot: r.meter.hot, tone: r.meter.tone } : null,
        bar: r.progress + '%', stop: r.stop + r.keys[0] }, `run box, tick ${ticks}`);
      const arrow = page.arrow();
      if (!r.target) assert.equal(arrow, null);
      else {
        assert.equal(arrow.words, r.target.words, `arrow, tick ${ticks}`);
        // (the arrow turns by the target's bearing from the car less the camera's look)
        const turn = Number(arrow.turn.match(/^rotate\((.*)rad\)$/)[1]);
        assert.ok(Math.abs(wrap(turn - (r.target.bearing - Math.atan2(seen.view.fx, -seen.view.fz)))) < 1e-9, `arrow turn, tick ${ticks}`);
      }
    }
  }
  return { core, page, tick, kept, ticks: () => ticks, events: coreEvents, holdX: (down) => { padX = down; page.holdX(down); } };
}

/** Manual controls toward `p`: steer at it, hold `cruise` m/s, and with `stop` come to rest on it. */
function toward(core, p, { cruise = 8, stop = false } = {}) {
  const f = core.frame();
  const d = Math.hypot(p.x - f.x, p.z - f.z);
  const steer = Math.max(-1, Math.min(1, wrap(Math.atan2(p.x - f.x, -(p.z - f.z)) - f.heading) * 2.5));
  const want = stop ? Math.min(cruise, Math.sqrt(Math.max(0, 6 * (d - 2)))) : cruise;
  return { throttle: f.speed < want - 0.3 ? 0.6 : f.speed > want + 0.5 ? -0.5 : 0, steer };
}

/** Drives along the route to a marker and comes to rest on it, until it offers its challenge. */
function toMarker(s, m, limit = 60 * 120) {
  const { core } = s;
  const at = core.route.nearest(m.x, m.z).s;
  for (let i = 0; i < limit; i++) {
    const f = core.frame(), here = core.route.nearest(f.x, f.z).s;
    const near = Math.hypot(m.x - f.x, m.z - f.z) < 40;
    s.tick(toward(core, near ? m : core.route.at(Math.min(here + 20, at)), { cruise: near ? 6 : 10, stop: near }));
    if (core.playgroundState().phase === 'intro' && Math.abs(core.frame().speed) < 0.5) return;
  }
  assert.fail('no offer at ' + m.id);
}

/** Away from a marker past the rearm distance along the route, then back from 60 m before it, until it offers again. */
function awayAndBack(s, m) {
  const { core } = s;
  const away = core.route.at(core.route.nearest(m.x, m.z).s + RULES.rearm + 30);
  for (let i = 0; i < 60 * 30 && core.playgroundState().dismissed; i++) s.tick(toward(core, away, { cruise: 6 }));
  assert.equal(core.playgroundState().dismissed, null);
  const back = core.route.at(core.route.nearest(m.x, m.z).s - 60);
  core.placeCar({ x: back.x, z: back.z, heading: back.heading, y: m.y });
  toMarker(s, m);
}

/** The trap's run, flat out through the camera, aiming past it on the line from the start, until its result. Returns the counts seen. */
function trapRun(s) {
  const { core, page } = s;
  const placed = page.places.at(-1).p;
  const { gate } = resolveChallenge(ALL_CHALLENGES.find((c) => c.id === 'trap-embarcadero'));
  const aim = { x: gate.x + (gate.x - placed.x) * 0.5, z: gate.z + (gate.z - placed.z) * 0.5 };
  const counted = [];
  for (let i = 0; i < 60 * 45 && core.playgroundState().phase !== 'result'; i++) {
    const raw = toward(core, aim, { cruise: 60 });
    raw.throttle = core.playgroundState().phase === 'count' ? 0 : 1;
    const now = s.tick(raw);
    if (now.text.count && !counted.some((c) => c.text === now.text.count.text)) counted.push({ ...now.text.count });
  }
  assert.equal(core.playgroundState().phase, 'result');
  return { counted, aim };
}

/** A trial's run: along its course at `cruise` m/s, aiming 12 m ahead, until its result. Returns the most the cab was off the slice's route. */
function runTrial(s, course, cruise = 16) {
  const { core } = s;
  let off = 0;
  for (let i = 0; i < 60 * 400 && core.playgroundState().phase !== 'result'; i++) {
    const f = core.frame(), at = course.route.nearest(f.x, f.z).s;
    const raw = toward(core, course.route.at(at + 12), { cruise });
    if (core.playgroundState().phase === 'count') raw.throttle = 0;
    s.tick(raw);
    off = Math.max(off, core.route.nearest(core.frame().x, core.frame().z).dist);
  }
  assert.equal(core.playgroundState().phase, 'result');
  return off;
}

test('the drive carries the game\'s challenges it can reach and run: two time trials and the speed trap, each where the game\'s page puts it on the whole city', async () => {
  const { world, roads } = await city;
  const core = createDriveCore(sliceText);
  const info = core.playgroundInfo();
  assert.deepEqual(info.markers.map((m) => m.id), HELD);
  const page = gamePlayground(() => ({ mode: 'intro', car: null }), { world, roads, ground: (x, z) => roadGround(world, x, z) });
  const game = page.api.list();
  for (const m of info.markers) {
    const g = game.find((c) => c.id === m.id);
    assert.deepEqual([m.x, m.z], [g.start.x, g.start.z], m.id);
    assert.ok(Math.abs(m.y - roadGround(world, m.x, m.z)) < 1e-9, m.id);
    const c = ALL_CHALLENGES.find((k) => k.id === m.id);
    assert.deepEqual([m.kind, m.name, m.label, m.colour, m.glyph], [c.kind, c.name, KINDS[c.kind].label, KINDS[c.kind].colour, KINDS[c.kind].glyph]);
  }
  // (each trial's course on the slice's streets is the game's on the whole city's, to the millimetre)
  const route = makeRoute(slice.itinerary);
  const held = heldChallenges(slice.roads, route, slice.drive, slice.drive.buffer * 0.7);
  for (const c of held.filter((k) => k.kind === 'trial')) {
    const g = game.find((k) => k.id === c.id);
    assert.equal(c.par, g.par);
    assert.ok(Math.abs(c.course.length - g.course.length) < 1e-6 && c.course.finish === g.course.finish, c.id);
    assert.equal(c.start.heading, g.start.heading);
  }
  // what is left out, and why: the Ferry Building's and the Wharf's photo hunts (the forecourt's
  // marker is 48 m off the route; the Wharf's crab sign 317 m), Beach St's drift ring (its marker
  // 105 m off), the deliveries (drops on the streets round), and the rest of the city, the areas'
  // and the newer kinds' things to do included (none of them is near the course)
  const near = ALL_CHALLENGES.filter((c) => !HELD.includes(c.id) && game.some((g) => g.id === c.id && route.nearest(g.start.x, g.start.z).s < slice.drive.to && route.nearest(g.start.x, g.start.z).dist < 200));
  assert.deepEqual(near.map((c) => c.id).sort(), ['deliver-ferry', 'deliver-wharf', 'drift-beach', 'photo-embarcadero', 'photo-wharf']);
});

test('the Embarcadero speed trap is the game\'s page tick for tick: its offer, the 3, 2, 1, the run to the camera at Pier 7, the medal, the best kept and the card that goes by itself', async () => {
  const s = await side();
  const { core, page } = s;
  const trap = core.playgroundInfo().markers.find((m) => m.kind === 'trap');
  toMarker(s, trap);
  const offer = core.playgroundText().offer;
  assert.deepEqual([offer.name, offer.goal, offer.challenge, offer.play, offer.rolls], ['Speed trap', 'Gold: 110 mph', 'Embarcadero speed trap', 'Play', false]);
  assert.equal(page.offer().key, 'Play · Y');
  core.playgroundKey('y'); page.press('y');
  // (the cab is put on the trap's line, standing, as the page asks main.js to put it)
  const { p: placed, opts } = page.places.at(-1), f = core.frame();
  assert.deepEqual([f.x, f.z, f.heading, f.speed], [placed.x, placed.z, placed.heading, 0]);
  assert.deepEqual(opts, { keepDriving: false });
  const { counted, aim } = trapRun(s);
  assert.deepEqual(counted.map((c) => c.text), ['3', '2', '1', PLAYGROUND_WORDS.go]);
  assert.deepEqual(counted.map((c) => c.task), ['Full speed past the camera!', 'Full speed past the camera!', 'Full speed past the camera!', null]);
  const result = core.playgroundText().card;
  assert.equal(result.kick, 'Embarcadero speed trap');
  assert.equal(result.best, PLAYGROUND_WORDS.first);
  assert.match(result.detail, /^\d+ mph through the gate$/);
  console.log(`# speed trap: ${result.detail}, ${result.medal ?? 'no medal'}, ${result.score}`);
  // the best is kept under the game's key, as the page keeps it, stamped with the app's clock
  assert.equal(s.kept.length, 1);
  const ours = JSON.parse(s.kept[0]), theirs = JSON.parse(page.storage.getItem(STORE_KEY));
  assert.equal(ours.bests['trap-embarcadero'].at, WALL);
  ours.bests['trap-embarcadero'].at = theirs.bests['trap-embarcadero'].at;
  assert.deepEqual(ours, theirs);
  // the card goes by itself: it stands its five seconds while the cab drives on, then once the cab is 12 m on
  let up = 0;
  for (let i = 0; i < 60 * 8 && core.playgroundState().phase === 'result'; i++) { s.tick(toward(core, aim, { cruise: 12 })); up++; }
  assert.equal(core.playgroundState().phase, 'free');
  assert.ok(up >= PLAYGROUND.result.s * 60 && up < (PLAYGROUND.result.s + 2) * 60, `the card stood ${up} ticks`);
  assert.equal(core.playgroundText().card, null);
  // (the cab well past the marker: the offer comes again when it comes back)
  s.tick({ throttle: 0, steer: 0 });
  assert.equal(core.playgroundState().dismissed, null);
});

test('a time trial from the Ferry Building to Pier 39 is the game\'s page tick for tick, the cab kept on the trial\'s own course where it leaves the drive\'s line', async () => {
  const s = await side();
  const { core, page } = s;
  const m = core.playgroundInfo().markers.find((k) => k.id === 'tt-ferry-pier39');
  toMarker(s, m);
  assert.equal(core.playgroundText().offer.goal, 'Par 1:47 · 1.4 mi');
  core.playgroundKey('y'); page.press('y');
  assert.deepEqual(page.places.at(-1).opts, { keepDriving: true });
  const route = makeRoute(slice.itinerary);
  const trial = heldChallenges(slice.roads, route, slice.drive, slice.drive.buffer * 0.7).find((c) => c.id === m.id);
  const recoveries = core.frame().recoveries;
  runTrial(s, trial.course);
  assert.equal(core.frame().recoveries, recoveries, 'put back during the trial');
  const result = core.playgroundText().card;
  assert.match(result.detail, /^\d:\d\d\.\d · par 1:47$/);
  assert.ok(['gold', 'silver', 'bronze'].includes(result.medal), result.medal);
  console.log(`# trial Ferry Building to Pier 39: ${result.detail}, ${result.medal}, ${s.ticks()} ticks`);
});

test('Pier 39 to Ghirardelli leaves the course by 105 m on its own streets and is not put back: Ghirardelli is on the wharf course\'s streets', async () => {
  const s = await side();
  const { core, page } = s;
  const m = core.playgroundInfo().markers.find((k) => k.id === 'tt-pier39-ghirardelli');
  // (the cab stood on the route 60 m before the marker, rolling in)
  const back = core.route.at(core.route.nearest(m.x, m.z).s - 60);
  core.placeCar({ x: back.x, z: back.z, heading: back.heading, y: roadGround((await city).world, back.x, back.z) });
  toMarker(s, m);
  core.playgroundKey('y'); page.press('y');
  const route = makeRoute(slice.itinerary);
  const trial = heldChallenges(slice.roads, route, slice.drive, slice.drive.buffer * 0.7).find((c) => c.id === m.id);
  const recoveries = core.frame().recoveries;
  const off = runTrial(s, trial.course, 13);
  assert.ok(off > 90, `off the route by ${off.toFixed(0)} m`);
  assert.equal(core.frame().recoveries, recoveries);
  // the card up, the cab stays at Ghirardelli; Drive on, and it stays there too: since Dec 24 the
  // slice carries the course list's Fisherman's Wharf sprint, whose streets (Beach, Polk, Bay, North
  // Point) are the drive's as its own route's are, so the drive's help leaves the cab on them
  for (let i = 0; i < 60 * 5; i++) s.tick({ throttle: 0, steer: 0, handbrake: 1 });
  assert.equal(core.frame().recoveries, recoveries);
  assert.equal(core.playgroundState().phase, 'result', 'a cab that stands keeps its card');
  core.playgroundKey('x'); page.press('x');
  assert.equal(core.playgroundState().phase, 'free');
  for (let i = 0; i < 60 * 5; i++) s.tick({ throttle: 0, steer: 0 });
  assert.equal(core.frame().recoveries, recoveries);
  const wharf = core.ways.find((w) => w.id === 'wharf').route, f = core.frame();
  assert.ok(wharf.nearest(f.x, f.z).dist < slice.drive.buffer, `on the wharf course's streets (${wharf.nearest(f.x, f.z).dist.toFixed(1)} m)`);
});

test('an offer put away stays away until the cab leaves its marker; a run stopped ends with no card and keeps nothing; the controller plays, holds X to stop, and Retry is the page\'s', async () => {
  const s = await side();
  const { core, page } = s;
  const trap = core.playgroundInfo().markers.find((m) => m.kind === 'trap');
  toMarker(s, trap);
  core.playgroundKey('x'); page.press('x');
  // (creeping round the marker: no offer)
  for (let i = 0; i < 120; i++) s.tick({ throttle: 0.15, steer: 0.4 });
  assert.equal(core.playgroundState().phase, 'free');
  assert.equal(core.playgroundState().dismissed, 'trap-embarcadero');
  awayAndBack(s, trap);
  // the controller's X plays the offer (A is a driving button: it does not)
  let now = s.tick({ throttle: 0, steer: 0 }, null, { a: true });
  assert.deepEqual([now.took.core, core.playgroundState().phase], [false, 'intro']);
  for (let i = 0; i < 3; i++) s.tick({ throttle: 0, steer: 0 });
  now = s.tick({ throttle: 0, steer: 0 }, null, { x: true });
  assert.deepEqual([now.took.core, core.playgroundState().phase], [true, 'count']);
  // X on the keyboard in the count: the run ends at once, with no card, and its marker waits until the cab has left it
  for (let i = 0; i < 60; i++) s.tick({ throttle: 0, steer: 0 });
  core.playgroundKey('x'); page.press('x');
  s.tick({ throttle: 0, steer: 0 });
  assert.deepEqual([core.playgroundState().phase, core.playgroundText().card, core.playgroundState().dismissed], ['free', null, 'trap-embarcadero']);
  assert.deepEqual(s.events.at(-1), { type: 'fail', id: 'trap-embarcadero', kind: 'trap', reason: 'left' });
  awayAndBack(s, trap);
  // Y, and into the run; then the controller's X held down: its line fills, and the run ends once it was held long enough
  core.playgroundKey('y'); page.press('y');
  for (let i = 0; i < 60 * 4; i++) s.tick({ throttle: 0, steer: 0 });
  assert.equal(core.playgroundState().phase, 'run');
  s.holdX(true);
  now = s.tick({ throttle: 0, steer: 0 }, null, { x: true });
  assert.equal(now.took.core, true);
  assert.deepEqual(now.text.hold, { words: PLAYGROUND_WORDS.hold, part: 0 });
  let held = 0, fullest = 0;
  for (let i = 0; i < 120 && core.playgroundState().phase === 'run'; i++) { const t = s.tick({ throttle: 0, steer: 0 }); fullest = Math.max(fullest, t.text.hold?.part ?? 0); held++; }
  assert.equal(core.playgroundState().phase, 'free');
  assert.ok(held >= 40 && held <= 44, `held ${held} ticks`);
  assert.ok(fullest > 0.9, `the line filled to ${fullest}`);
  assert.equal(core.playgroundText().hold, null);
  s.holdX(false);
  s.tick({ throttle: 0, steer: 0 });
  assert.equal(s.kept.length, 0, 'a stopped run keeps nothing');
  // a short press of X in a run: the line shows a moment, and the run goes on
  awayAndBack(s, trap);
  core.playgroundKey('y'); page.press('y');
  for (let i = 0; i < 60 * 4; i++) s.tick({ throttle: 0, steer: 0 });
  s.holdX(true);
  s.tick({ throttle: 0, steer: 0 }, null, { x: true });
  for (let i = 0; i < 10; i++) s.tick({ throttle: 0, steer: 0 });
  s.holdX(false);
  for (let i = 0; i < 30; i++) { const t = s.tick({ throttle: 0, steer: 0 }); assert.ok(t.text.hold, 'the line stays a moment'); }
  assert.equal(core.playgroundState().phase, 'run');
  for (let i = 0; i < 90; i++) s.tick({ throttle: 0, steer: 0 });
  assert.equal(core.playgroundText().hold, null);
  assert.equal(core.playgroundState().phase, 'run');
  core.playgroundKey('x'); page.press('x');
  s.tick({ throttle: 0, steer: 0 });
  // a run to its end: on the result A plays again only from a slow cab off the gas; Y plays again at any speed, the cab put on the line again
  awayAndBack(s, trap);
  core.playgroundKey('y'); page.press('y');
  trapRun(s);
  now = s.tick({ throttle: 1, steer: 0 }, null, { a: true, driving: true });
  assert.deepEqual([now.took.core, core.playgroundState().phase], [false, 'result']);
  const places = page.places.length;
  core.playgroundKey('y'); page.press('y');
  s.tick({ throttle: 0, steer: 0 });
  assert.deepEqual([core.playgroundState().phase, page.places.length], ['count', places + 1]);
  // B in the count is the car's own
  now = s.tick({ throttle: 0, steer: 0 }, null, { b: true });
  assert.deepEqual([now.took.core, core.playgroundState().phase], [false, 'count']);
  core.playgroundKey('x'); page.press('x');
  s.tick({ throttle: 0, steer: 0 });
  assert.equal(core.playgroundState().phase, 'free');
});

test('the assisted drive shows the markers but no offer, and a race on its grid hides them', async () => {
  const s = await side();
  const { core } = s;
  const trap = core.playgroundInfo().markers.find((m) => m.kind === 'trap');
  // (the drive's first frame at its start: since Dec 30 a marker beside where a drive begins offers nothing until left, travel.mjs createPutAway)
  s.tick({ throttle: 0, steer: 0 });
  core.placeCar({ x: trap.x, z: trap.z, heading: 5.653, y: trap.y });
  for (let i = 0; i < 60; i++) s.tick(null, { cruise: 0, brake: 1 });
  assert.equal(core.playgroundState().phase, 'free');
  assert.equal(core.playgroundText().view.hidden, false);
  s.tick({ throttle: 0, steer: 0 });
  assert.equal(core.playgroundState().phase, 'intro');
  // the race: on its grid the markers hide, and no offer shows
  core.startRace({ rivals: 1 });
  for (let i = 0; i < 30; i++) s.tick({ throttle: 0, steer: 0 });
  assert.equal(core.playgroundText().view.hidden, true);
  assert.equal(core.playgroundState().phase, 'free');
  assert.equal(core.playgroundText().offer, null);
});

test('the bundle runs the playground through the bridge in a bare JavaScript context exactly as the module does', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bundled = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createBridge(sliceText);
  for (const b of [bundled, module]) { b.playgroundClock(WALL); b.playgroundLook(0, 0, 0, 0); }
  assert.equal(bundled.playgroundInfo(), module.playgroundInfo());
  const trap = JSON.parse(module.playgroundInfo()).markers.find((m) => m.kind === 'trap');
  const core = module.core;
  for (let i = 0; i < 60 * 90; i++) {
    const f = core.frame();
    const at = core.route.nearest(trap.x, trap.z).s, here = core.route.nearest(f.x, f.z).s;
    const near = Math.hypot(trap.x - f.x, trap.z - f.z) < 40;
    const raw = toward(core, near ? trap : core.route.at(Math.min(here + 20, at)), { cruise: near ? 6 : 10, stop: near });
    const args = [3, raw.throttle, raw.steer, 0, 0, 0];
    assert.deepEqual(Array.from(bundled.tick(...args)), Array.from(module.tick(...args)), `tick ${i}`);
    assert.equal(bundled.playgroundText(), module.playgroundText());
    if (JSON.parse(module.playgroundText()).phase === PLAYGROUND_PHASES.intro) break;
  }
  assert.equal(JSON.parse(module.playgroundText()).phase, PLAYGROUND_PHASES.intro);
  for (const b of [bundled, module]) b.playgroundKey('y');
  for (let i = 0; i < 60 * 30; i++) {
    const args = [3, i < 200 ? 0 : 1, 0, 0, 0, 0];
    assert.deepEqual(Array.from(bundled.tick(...args)), Array.from(module.tick(...args)));
    assert.equal(bundled.playgroundText(), module.playgroundText());
  }
  assert.equal(bundled.events(), module.events());
});

test('a best the device kept is the playground\'s, and a new drive keeps it', () => {
  const core = createDriveCore(sliceText);
  const kept = { bests: { 'trap-embarcadero': { score: 844, medal: 'gold', detail: '84 mph through the gate', at: WALL, tries: 2 } }, runs: 2 };
  core.keep({ [STORE_KEY]: JSON.stringify(kept) });
  const trap = core.playgroundInfo().markers.find((m) => m.kind === 'trap');
  for (const again of [false, true]) {
    if (again) core.reset();
    // (the drive's first frame at its start, then the cab placed by the trap: one placed there before it would begin beside it, put aside)
    core.step({ throttle: 0, steer: 0 });
    core.placeCar({ x: trap.x, z: trap.z, heading: 5.653, y: trap.y });
    core.step({ throttle: 0, steer: 0 });
    assert.deepEqual(core.playgroundState().bests['trap-embarcadero'], kept.bests['trap-embarcadero']);
    assert.equal(core.playgroundText().offer.challenge, 'Embarcadero speed trap');
  }
});

test('the markers\' numbers (PLAYGROUND_VIEW, which the kit\'s PlaygroundMarks draws with) size, lift, show and pulse each piece and light each beam as the game\'s own view does, frame by frame', async () => {
  const { exportPlaygroundReference } = await import('../tools/export-reference.mjs');
  const ref = exportPlaygroundReference();
  const V = ref.info.view, S = ref.marksScript, B = V.beam;
  // (three's MathUtils.smoothstep and clamp, as light-beam.js updateBeam takes them)
  const smooth = (x, a, b) => { if (x <= a) return 0; if (x >= b) return 1; const t = (x - a) / (b - a); return t * t * (3 - 2 * t); };
  const beam = (far, { opacity, wide }) => { const strength = opacity * smooth(far, B.near, B.far); return strength > B.gone ? [Math.max(B.min, Math.min(wide, far / B.perM)), strength] : null; };
  // (the kit's update, line for line: PlaygroundMarks.update)
  let clock = 0;
  const trap = ref.info.markers.find((m) => m.kind === 'trap');
  const want = new Map(ref.marks.map((m) => [m.frame, m]));
  let compared = 0, shown = 0, targets = 0, badgesOff = 0, beamsOff = 0, fromAir = 0;
  for (let f = 0; f < S.frames; f++) {
    clock += S.dt;
    const within = ([a, b]) => f >= a && f < b;
    const eye = { x: trap.x + S.from + S.by * f, y: trap.y + (within(S.high) ? S.highUp : S.up), z: trap.z };
    const running = within(S.run), hidden = within(S.hidden), quiet = within(S.quiet);
    const w = want.get(f);
    if (!w) continue;
    for (const m of ref.info.markers) {
      const d = Math.hypot(m.x - eye.x, m.z - eye.z), air = eye.y - m.y, g = w.drawn.markers[m.id];
      if (hidden || running || !(d < V.showM)) { assert.equal(g.shown, false, `frame ${f} ${m.id}`); continue; }
      const s = Math.max(V.badge.min, Math.min(V.badge.max, d * V.badge.perM));
      const badgeShown = !quiet && (air > V.badge.air || d < V.badge.near);
      assert.deepEqual(g, { shown: true, badge: [s * V.badge.aspect, s], badgeUp: V.badge.up + Math.min(V.badge.riseMax, d * V.badge.risePerM), badgeShown,
        beam: quiet ? null : beam(Math.hypot(d, air), B.marker), ring: V.ring.pulse.base + V.ring.pulse.swing * Math.sin(clock * V.ring.pulse.rate + m.id.length) }, `frame ${f} ${m.id}`);
      shown++;
      if (!badgeShown) badgesOff++;
      if (!g.beam) beamsOff++;
      if (air > V.badge.air && d >= V.badge.near) fromAir++;
    }
    if (running) {
      const at = w.drawn.target.at, far = Math.hypot(at[0] - eye.x, at[1] - eye.y, at[2] - eye.z);
      assert.deepEqual([at[0], at[2], w.drawn.target.beam, w.drawn.target.ring],
        [eye.x + S.ahead, eye.z, beam(far, B.target), V.target.pulse.base + V.target.pulse.swing * Math.sin(clock * V.target.pulse.rate)], `frame ${f} target`);
      targets++;
    } else assert.equal(w.drawn.target, null);
    compared++;
  }
  assert.equal(compared, ref.marks.length);
  assert.ok(shown > 20 && targets > 10 && badgesOff > 5 && beamsOff > 5 && fromAir > 2, `${shown} markers, ${targets} targets, ${badgesOff} badges off, ${beamsOff} beams off, ${fromAir} from the air`);
  // (and through the bridge: the trap's run as the app reads it, its best kept stamped with the app's clock)
  assert.deepEqual(ref.keys.map((k) => k.key), ['x']);
  assert.deepEqual(ref.pads.map((k) => [k.a, k.x, k.took]), [[1, 0, 0], [0, 1, 1]]);
  assert.equal(ref.stores.length, 1);
  assert.equal(JSON.parse(ref.stores[0].text).bests['trap-embarcadero'].at, ref.wall);
  assert.equal(ref.texts.find((t) => t.text.phase === PLAYGROUND_PHASES.result).text.card.medal, 'gold');
});

test('the scene draws the markers in the game\'s own pieces, paint, beam light and badges', async () => {
  const { readFCMesh } = await import('../tools/fcmesh.mjs');
  const { readBadges } = await import('../tools/capture-playground-badges.mjs');
  const { gamePlaygroundView } = await import('../tools/game-playground-view.mjs');
  const { readPNG } = await import('../tools/road-air.mjs');
  const { Color } = await import('three');
  const scene = JSON.parse(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url), 'utf8'));
  const view = scene.playground;
  assert.deepEqual(view.kinds, ['trial', 'trap']);
  assert.deepEqual(Object.keys(view.badges), HELD);
  assert.deepEqual([view.pieces, view.facing, view.opacity, view.target], [['beam', 'ring'], ['beam'], { ring: 0.8 }, { ring: 0.9 }]);
  const file = readFCMesh(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/playground.fcm', import.meta.url)));
  const node = (name) => { const n = file.header.nodes.find((k) => k.name === name); assert.ok(n, name); return n; };
  const core = createDriveCore(sliceText), info = core.playgroundInfo(), V = info.view;
  const game = gamePlaygroundView(info.markers, core.ground);
  const bounds = (positions) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], positions[i + k]); hi[k] = Math.max(hi[k], positions[i + k]); }
    return [lo, hi];
  };
  const near = (a, b, what, within = 1e-4) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < within, `${what}: ${a} vs ${b}`));
  const linearOf = (hex) => { const c = new Color().set(hex); return [c.r, c.g, c.b, 1]; };
  /** A beam: the strip as wide as the game's cylinder, standing on its foot 70 m up, facing +z, its picture the shader's light `middle² (1 - up)^1.3`, tinted. */
  const beamCheck = (name, colour) => {
    const n = node(name), [lo, hi] = bounds(file.part(n.parts[0]).positions);
    near([lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]], [-V.beam.radius, 0, 0, V.beam.radius, V.columnH, 0], name);
    const mat = file.header.materials[n.parts[0].material];
    near(mat.base, linearOf(colour), `${name} paint`);
    assert.deepEqual([mat.alpha, mat.unlit], ['blend', true]);
    const picture = readPNG(Buffer.from(file.image(mat.baseTex)));
    assert.deepEqual([picture.width, picture.height], [view.picture.width, view.picture.height]);
    const alpha = (i, j) => picture.px[(j * picture.width + i) * picture.channels + 3] / 255;
    for (const [u, up] of [[0.5, 0], [0.25, 0.1], [0.9, 0.5], [0.5, 0.95]]) {
      const i = Math.floor(u * picture.width), j = Math.floor((1 - up) * picture.height - 0.5), across = ((i + 0.5) / picture.width) * 2 - 1, v = 1 - (j + 0.5) / picture.height;
      assert.ok(Math.abs(alpha(i, j) - (1 - across * across) * (1 - v) ** V.beam.power) < 1 / 255 + 1e-9, `${name} light at ${u}, ${up}`);
    }
  };
  for (const kind of view.kinds) {
    const m = info.markers.find((k) => k.kind === kind), p = game.pieces.get(m.id);
    beamCheck(`beam-${kind}`, m.colour);
    assert.equal('#' + p.beam.material.uniforms.color.value.getHexString(), m.colour);
    const [rlo, rhi] = bounds(file.part(node(`ring-${kind}`).parts[0]).positions);
    near([rlo[0], rhi[0], rlo[1], rhi[1]], [-5.4, 5.4, 0.12, 0.12], `ring-${kind}`);
    near(file.header.materials[node(`ring-${kind}`).parts[0].material].base, linearOf(m.colour), `${kind} ring paint`);
  }
  beamCheck('target-beam', V.beam.target.colour);
  const [tlo, thi] = bounds(file.part(node('target-ring').parts[0]).positions);
  near([tlo[1], thi[1]], [0.15, 0.15], 'target ring');
  near(file.header.materials[node('target-ring').parts[0].material].base, linearOf(V.target.colour), 'target ring paint');
  // (each badge: the game's own picture on a 1 by 1 m quad standing on the sprite's centre)
  const badges = readBadges();
  for (const m of info.markers) {
    const n = node(view.badges[m.id]), part = file.part(n.parts[0]);
    const [lo, hi] = bounds(part.positions);
    near([lo[0], lo[1], hi[0], hi[1], lo[2], hi[2]], [-0.16, 0, 0.84, 1, 0, 0], m.id);
    const mat = file.header.materials[n.parts[0].material];
    assert.ok(Buffer.from(file.image(mat.baseTex)).equals(badges.files.get(`badge-${m.id}.png`)), `${m.id}: the captured picture`);
    assert.equal(mat.unlit, true);
  }
});
