// The game's playground on the drive (core/playground.mjs), held to the game's own page module,
// waterfront/playground/index.js attachPlayground, run untouched on a stand-in page
// (game-playground.mjs) over the game's whole city, beside the drive core tick by tick: the
// markers, the card, the 3, 2, 1, the run, its clock, words and target, the result, the medal and
// the best kept on the device.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore } from '../core/drive-core.mjs';
import { createBridge } from '../core/bridge.mjs';
import { PLAYGROUND_PHASES, PLAYGROUND_WORDS, heldChallenges } from '../core/playground.mjs';
import { CHALLENGES, RULES, resolveChallenge } from '../../waterfront/playground/challenges.mjs';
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
  const kept = [];
  let ticks = 0;
  /** What both have now: index.js's state() and the words it shows, as the core says them and as the page wrote them. */
  const both = () => {
    const a = core.playgroundState(), b = page.api.state();
    const plain = (s) => ({ phase: s.phase, id: s.id, t: s.t, hud: s.hud, last: s.last, dismissed: s.dismissed,
      bests: Object.fromEntries(Object.entries(s.bests).map(([id, best]) => [id, { ...best, at: null }])) });
    return { core: plain(a), game: plain(b), text: core.playgroundText() };
  };
  /** One tick of the core with `raw` (or the assisted driver's `assist`), then the page's frame with the camera where the core's playground looked. */
  function tick(raw, assist = null) {
    if (assist) core.stepAssist(assist); else core.step(raw);
    for (const e of core.takeEvents()) if (e.type === 'store' && e.key === STORE_KEY) kept.push(e.text);
    const seen = core.playgroundSeen();
    page.frame(seen.ms, { x: seen.view.x, y: core.frame().y + 1.5, z: seen.view.z, fx: seen.view.fx, fz: seen.view.fz });
    ticks++;
    const now = both();
    assert.deepEqual(now.core, now.game, `tick ${ticks}`);
    words(now.text, seen);
    return now;
  }
  /** The core's words are the page's: the card, the run box, the arrow, the count and the toast. */
  function words(text, seen) {
    assert.equal(text.count, page.count(), `count, tick ${ticks}`);
    assert.equal(text.toast, page.toast(), `toast, tick ${ticks}`);
    const card = page.card();
    if (!text.card) assert.equal(card, null, `card, tick ${ticks}`);
    else if (text.phase === PLAYGROUND_PHASES.intro) {
      const c = text.card;
      assert.deepEqual(card.parts.map((p) => p.text), [c.kick, c.title, c.line, c.district + c.goal + c.best, c.buttons[0] + 'Y' + c.buttons[1] + 'X'], `intro card, tick ${ticks}`);
    } else {
      const c = text.card, want = [c.kick];
      if (c.score !== undefined) {
        want.push(c.score);
        if (c.medal) want.push(c.medal, ''); else want.push(c.noMedal);
        if (c.newBest) want.push(PLAYGROUND_WORDS.newBest);
        want.push(c.detail, c.best);
      } else want.push(c.title, c.detail);
      want.push(c.buttons[0] + 'Y' + c.buttons[1] + 'X');
      assert.equal(card.result, true);
      assert.deepEqual(card.parts.map((p) => p.text), want, `result card, tick ${ticks}`);
    }
    const box = page.runBox();
    if (!text.run) assert.equal(box, null, `run box, tick ${ticks}`);
    else {
      const r = text.run;
      assert.deepEqual(box, { label: r.label, name: r.name, clock: r.clock, urgent: r.urgent, lines: r.lines.join('\n'), bar: `width:${r.progress}%`, stop: r.stop + 'X' }, `run box, tick ${ticks}`);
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
  return { core, page, tick, kept, ticks: () => ticks };
}

/** Manual controls toward `p`: steer at it, hold `cruise` m/s, and with `stop` come to rest on it. */
function toward(core, p, { cruise = 8, stop = false } = {}) {
  const f = core.frame();
  const d = Math.hypot(p.x - f.x, p.z - f.z);
  const steer = Math.max(-1, Math.min(1, wrap(Math.atan2(p.x - f.x, -(p.z - f.z)) - f.heading) * 2.5));
  const want = stop ? Math.min(cruise, Math.sqrt(Math.max(0, 6 * (d - 2)))) : cruise;
  return { throttle: f.speed < want - 0.3 ? 0.6 : f.speed > want + 0.5 ? -0.5 : 0, steer };
}

/** Drives along the route to a marker and comes to rest on it, until its card is up. */
function toMarker(s, m, limit = 60 * 120) {
  const { core } = s;
  const at = core.route.nearest(m.x, m.z).s;
  for (let i = 0; i < limit; i++) {
    const f = core.frame(), here = core.route.nearest(f.x, f.z).s;
    const near = Math.hypot(m.x - f.x, m.z - f.z) < 40;
    s.tick(toward(core, near ? m : core.route.at(Math.min(here + 20, at)), { cruise: near ? 6 : 10, stop: near }));
    if (core.playgroundState().phase === 'intro') return;
  }
  assert.fail('no card at ' + m.id);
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
    const c = CHALLENGES.find((k) => k.id === m.id);
    assert.deepEqual([m.kind, m.name], [c.kind, c.name]);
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
  // 105 m off), the deliveries (drops on the streets round), and the rest of the city
  const near = CHALLENGES.filter((c) => !HELD.includes(c.id) && game.some((g) => g.id === c.id && route.nearest(g.start.x, g.start.z).s < slice.drive.to && route.nearest(g.start.x, g.start.z).dist < 200));
  assert.deepEqual(near.map((c) => c.id).sort(), ['deliver-ferry', 'deliver-wharf', 'drift-beach', 'photo-embarcadero', 'photo-wharf']);
});

test('the Embarcadero speed trap is the game\'s page tick for tick: its card, the 3, 2, 1, the run to the camera at Pier 7, the gold and the best kept', async () => {
  const s = await side();
  const { core, page } = s;
  const trap = core.playgroundInfo().markers.find((m) => m.kind === 'trap');
  toMarker(s, trap);
  const card = core.playgroundText().card;
  assert.deepEqual([card.kick, card.title, card.goal, card.best, card.buttons], ['Speed trap', 'Embarcadero speed trap', 'Gold: 72 mph', PLAYGROUND_WORDS.untried, ['Start', 'Not now']]);
  core.playgroundKey('y'); page.press('y');
  // (the cab is put on the trap's line, standing, as the page asks main.js to put it)
  const placed = page.places.at(-1).p, f = core.frame();
  assert.deepEqual([f.x, f.z, f.heading, f.speed], [placed.x, placed.z, placed.heading, 0]);
  // (flat out through the camera, aiming past it on the line from the start)
  const { gate } = resolveChallenge(CHALLENGES.find((c) => c.id === 'trap-embarcadero'));
  const aim = { x: gate.x + (gate.x - placed.x) * 0.5, z: gate.z + (gate.z - placed.z) * 0.5 };
  const counted = new Set();
  for (let i = 0; i < 60 * 45 && core.playgroundState().phase !== 'result'; i++) {
    const raw = toward(core, aim, { cruise: 45 });
    raw.throttle = core.playgroundState().phase === 'count' ? 0 : 1;
    const now = s.tick(raw);
    if (now.text.count) counted.add(now.text.count);
  }
  assert.deepEqual([...counted], ['3', '2', '1', PLAYGROUND_WORDS.go]);
  const result = core.playgroundText().card;
  assert.equal(result.medal, 'gold');
  assert.equal(result.best, PLAYGROUND_WORDS.first);
  assert.match(result.detail, /^\d+ mph through the gate$/);
  // the best is kept under the game's key, as the page keeps it, stamped with the app's clock
  assert.equal(s.kept.length, 1);
  const ours = JSON.parse(s.kept[0]), theirs = JSON.parse(page.storage.getItem(STORE_KEY));
  assert.equal(ours.bests['trap-embarcadero'].at, WALL);
  ours.bests['trap-embarcadero'].at = theirs.bests['trap-embarcadero'].at;
  assert.deepEqual(ours, theirs);
  // Retry: the same card's Y, the cab put on the line again; Drive on puts the card away until the cab leaves the marker
  core.playgroundKey('x'); page.press('x');
  assert.equal(core.playgroundState().dismissed, 'trap-embarcadero');
  assert.equal(page.api.state().dismissed, 'trap-embarcadero');
  assert.equal(core.playgroundText().card, null);
  // (the cab well past the marker: the next frame lets the card show again when it comes back)
  s.tick({ throttle: 0, steer: 0 });
  assert.equal(core.playgroundState().dismissed, null);
});

test('a time trial from the Ferry Building to Pier 39 is the game\'s page tick for tick, the cab kept on the trial\'s own course where it leaves the drive\'s line', async () => {
  const s = await side();
  const { core, page } = s;
  const m = core.playgroundInfo().markers.find((k) => k.id === 'tt-ferry-pier39');
  toMarker(s, m);
  assert.equal(core.playgroundText().card.goal, 'Par 2:21.0 · 2.3 km');
  core.playgroundKey('y'); page.press('y');
  const route = makeRoute(slice.itinerary);
  const trial = heldChallenges(slice.roads, route, slice.drive, slice.drive.buffer * 0.7).find((c) => c.id === m.id);
  const recoveries = core.frame().recoveries;
  runTrial(s, trial.course);
  assert.equal(core.frame().recoveries, recoveries, 'put back during the trial');
  const result = core.playgroundText().card;
  assert.match(result.detail, /^\d:\d\d\.\d · par 2:21\.0$/);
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
  core.playgroundKey('x'); page.press('x');
  for (let i = 0; i < 60 * 5; i++) s.tick({ throttle: 0, steer: 0 });
  assert.equal(core.frame().recoveries, recoveries);
  const wharf = core.ways.find((w) => w.id === 'wharf').route, f = core.frame();
  assert.ok(wharf.nearest(f.x, f.z).dist < slice.drive.buffer, `on the wharf course's streets (${wharf.nearest(f.x, f.z).dist.toFixed(1)} m)`);
});

test('a card put away stays away until the cab leaves its marker, a run stopped has no score, and Retry and Drive on are the page\'s', async () => {
  const s = await side();
  const { core, page } = s;
  const trap = core.playgroundInfo().markers.find((m) => m.kind === 'trap');
  toMarker(s, trap);
  core.playgroundKey('x'); page.press('x');
  // (creeping round the marker: no card)
  for (let i = 0; i < 120; i++) s.tick({ throttle: 0.15, steer: 0.4 });
  assert.equal(core.playgroundState().phase, 'free');
  assert.equal(core.playgroundState().dismissed, 'trap-embarcadero');
  // away past the rearm distance, and back
  const away = core.route.at(core.route.nearest(trap.x, trap.z).s + RULES.rearm + 30);
  for (let i = 0; i < 60 * 30 && core.playgroundState().dismissed; i++) s.tick(toward(core, away, { cruise: 6 }));
  assert.equal(core.playgroundState().dismissed, null);
  // (the cab stood on the route 60 m before the marker again, rolling in)
  const back = core.route.at(core.route.nearest(trap.x, trap.z).s - 60);
  core.placeCar({ x: back.x, z: back.z, heading: back.heading, y: trap.y });
  toMarker(s, trap);
  // Start, then stop in the count: no score
  core.playgroundKey('y'); page.press('y');
  for (let i = 0; i < 60; i++) s.tick({ throttle: 0, steer: 0 });
  core.playgroundKey('x'); page.press('x');
  s.tick({ throttle: 0, steer: 0 });
  assert.deepEqual([core.playgroundText().card.title, core.playgroundText().card.detail], [PLAYGROUND_WORDS.noScore, PLAYGROUND_WORDS.stopped]);
  // Retry: counting again
  core.playgroundKey('y'); page.press('y');
  for (let i = 0; i < 60 * 4; i++) s.tick({ throttle: 0, steer: 0 });
  assert.equal(core.playgroundState().phase, 'run');
  core.playgroundKey('x'); page.press('x');
  s.tick({ throttle: 0, steer: 0 });
  core.playgroundKey('x'); page.press('x');
  s.tick({ throttle: 0, steer: 0 });
  assert.equal(core.playgroundState().phase, 'free');
  assert.equal(core.playgroundState().dismissed, 'trap-embarcadero');
  assert.equal(s.kept.length, 0, 'a stopped run keeps nothing');
});

test('the assisted drive shows the markers but no card, and a race on its grid hides them', async () => {
  const s = await side();
  const { core } = s;
  const trap = core.playgroundInfo().markers.find((m) => m.kind === 'trap');
  core.placeCar({ x: trap.x, z: trap.z, heading: 5.653, y: trap.y });
  for (let i = 0; i < 60; i++) s.tick(null, { cruise: 0, brake: 1 });
  assert.equal(core.playgroundState().phase, 'free');
  assert.equal(core.playgroundText().view.hidden, false);
  s.tick({ throttle: 0, steer: 0 });
  assert.equal(core.playgroundState().phase, 'intro');
  // the race: on its grid the markers hide, and no card shows
  core.startRace({ rivals: 1 });
  for (let i = 0; i < 30; i++) s.tick({ throttle: 0, steer: 0 });
  assert.equal(core.playgroundText().view.hidden, true);
  assert.equal(core.playgroundState().phase, 'free');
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

test('a best the device kept shows on the card, and a new drive keeps it', () => {
  const core = createDriveCore(sliceText);
  const kept = { bests: { 'trap-embarcadero': { score: 844, medal: 'gold', detail: '84 mph through the gate', at: WALL, tries: 2 } }, runs: 2 };
  core.keep({ [STORE_KEY]: JSON.stringify(kept) });
  const trap = core.playgroundInfo().markers.find((m) => m.kind === 'trap');
  for (const again of [false, true]) {
    if (again) core.reset();
    core.placeCar({ x: trap.x, z: trap.z, heading: 5.653, y: trap.y });
    core.step({ throttle: 0, steer: 0 });
    const card = core.playgroundText().card;
    assert.deepEqual([card.best, card.medal, card.tried], [PLAYGROUND_WORDS.best + 844, 'gold', true]);
  }
});

test('the markers\' numbers (PLAYGROUND_VIEW, which the kit\'s PlaygroundMarks draws with) size, lift and pulse each piece as the game\'s own view does, frame by frame', async () => {
  const { exportPlaygroundReference } = await import('../tools/export-reference.mjs');
  const ref = exportPlaygroundReference();
  const V = ref.info.view, S = ref.marksScript;
  // (the kit's update, line for line: PlaygroundMarks.update)
  let clock = 0;
  const trap = ref.info.markers.find((m) => m.kind === 'trap');
  const want = new Map(ref.marks.map((m) => [m.frame, m]));
  let compared = 0, shown = 0, targets = 0;
  for (let f = 0; f < S.frames; f++) {
    clock += S.dt;
    const eye = { x: trap.x + S.from + S.by * f, y: trap.y + S.up, z: trap.z };
    const within = ([a, b]) => f >= a && f < b;
    const running = within(S.run), hidden = within(S.hidden), quiet = within(S.quiet);
    const w = want.get(f);
    if (!w) continue;
    for (const m of ref.info.markers) {
      const d = Math.hypot(m.x - eye.x, m.z - eye.z), air = eye.y - m.y, g = w.drawn.markers[m.id];
      if (hidden || running || !(d < V.showM)) { assert.equal(g.shown, false, `frame ${f} ${m.id}`); continue; }
      const s = Math.max(V.badge.min, Math.min(V.badge.max, d * V.badge.perM));
      const width = Math.max(V.width.min, Math.min(V.width.max, d / V.width.perM + air / V.width.perAir));
      assert.deepEqual(g, { shown: true, badge: [s * V.badge.aspect, s], badgeUp: V.badge.up + Math.min(V.badge.riseMax, d * V.badge.risePerM), width, columns: !quiet,
        ring: V.ring.pulse.base + V.ring.pulse.swing * Math.sin(clock * V.ring.pulse.rate + m.id.length) }, `frame ${f} ${m.id}`);
      shown++;
    }
    if (running) {
      const t = { x: eye.x + S.ahead, z: eye.z }, tw = V.target.width;
      assert.deepEqual([w.drawn.target.at[0], w.drawn.target.at[2], w.drawn.target.width, w.drawn.target.ring],
        [t.x, t.z, Math.max(tw.min, Math.min(tw.max, Math.hypot(t.x - eye.x, t.z - eye.z) / tw.perM)), V.target.pulse.base + V.target.pulse.swing * Math.sin(clock * V.target.pulse.rate)], `frame ${f} target`);
      targets++;
    } else assert.equal(w.drawn.target, null);
    compared++;
  }
  assert.equal(compared, ref.marks.length);
  assert.ok(shown > 20 && targets > 10, `${shown} markers, ${targets} targets`);
  // (and through the bridge: the trap's run as the app reads it, its best kept stamped with the app's clock)
  assert.deepEqual(ref.keys.map((k) => k.key), ['y', 'x']);
  assert.equal(ref.stores.length, 1);
  assert.equal(JSON.parse(ref.stores[0].text).bests['trap-embarcadero'].at, ref.wall);
  assert.equal(ref.texts.find((t) => t.text.phase === PLAYGROUND_PHASES.result).text.card.medal, 'gold');
});

test('the scene draws the markers in the game\'s own pieces, paint and badges', async () => {
  const { readFCMesh } = await import('../tools/fcmesh.mjs');
  const { readBadges } = await import('../tools/capture-playground-badges.mjs');
  const { gamePlaygroundView } = await import('../tools/game-playground-view.mjs');
  const { Color } = await import('three');
  const scene = JSON.parse(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url), 'utf8'));
  const view = scene.playground;
  assert.deepEqual(view.kinds, ['trial', 'trap']);
  assert.deepEqual(Object.keys(view.badges), HELD);
  assert.deepEqual([view.opacity, view.target], [{ column: 0.22, core: 0.55, ring: 0.8 }, { column: 0.3, core: 0.7, ring: 0.9 }]);
  const file = readFCMesh(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/playground.fcm', import.meta.url)));
  const node = (name) => { const n = file.header.nodes.find((k) => k.name === name); assert.ok(n, name); return n; };
  const core = createDriveCore(sliceText), info = core.playgroundInfo();
  const game = gamePlaygroundView(info.markers, core.ground);
  const bounds = (positions) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], positions[i + k]); hi[k] = Math.max(hi[k], positions[i + k]); }
    return [lo, hi];
  };
  const near = (a, b, what) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-4, `${what}: ${a} vs ${b}`));
  for (const kind of view.kinds) {
    const m = info.markers.find((k) => k.kind === kind), p = game.pieces.get(m.id);
    // (the column standing on its foot, 70 m up; its core; the ring flat and 0.12 m up; all in the kind's colour, whole alpha, blended)
    const [clo, chi] = bounds(file.part(node(`column-${kind}`).parts[0]).positions);
    near([clo[0], clo[1], chi[0], chi[1]], [-1.5, 0, 1.5, 70], `column-${kind}`);
    const corePos = file.part(node(`core-${kind}`).parts[0]).positions, [, khi] = bounds(corePos);
    let radius = 0;
    for (let i = 0; i < corePos.length; i += 3) radius = Math.max(radius, Math.hypot(corePos[i], corePos[i + 2]));
    near([radius, khi[1]], [0.45, 70], `core-${kind}`);
    const [rlo, rhi] = bounds(file.part(node(`ring-${kind}`).parts[0]).positions);
    near([rlo[0], rhi[0], rlo[1], rhi[1]], [-5.4, 5.4, 0.12, 0.12], `ring-${kind}`);
    const mat = file.header.materials[node(`column-${kind}`).parts[0].material];
    const c = new Color().set(m.colour);
    near(mat.base, [c.r, c.g, c.b, 1], `${kind} paint`);
    assert.equal(mat.alpha, 'blend');
    assert.equal('#' + p.column.material.color.getHexString(), m.colour);
  }
  const [tlo, thi] = bounds(file.part(node('target-ring').parts[0]).positions);
  near([tlo[1], thi[1]], [0.15, 0.15], 'target ring');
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
