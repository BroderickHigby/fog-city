// The game's fare run round a taxi shift (visionos/core/fare-run.mjs): the web game's
// sticky/fare-run.mjs, combo.mjs, store.mjs, ride-box.mjs and lively-fares/show.mjs run in the core
// as they are, and the glue the two page modules keep round them is mirrored there under a drift
// guard. Here it is held to those page modules themselves, untouched (sticky/index.js attachSticky
// and lively-fares/index.js attachLivelyFares on a stand-in page: tests/game-fare-run.mjs), fed what
// main.js would hand them after every tick of a shift the player drives by hand:
//   tick by tick  the shift (on, its clock, the fares paid, the chain, the rides in a row, the fare
//                 in hand), the ride box's words, the lively layer's stage and cues and what it puts
//                 up (the caption, the tip pop with the bump meter's face, the rating, the next
//                 fare's tag), the riders asked for and offered just ahead, the tips paid into the
//                 wallet; the same key letting a rider out ends the shift with no card; the next
//                 shift's end (its note, or its card) and the record kept
//   the dashboard the game's trip meter hidden while the run is on; the run's frame column; the app
//   and the end   ending a drive ends a run still on, as its own end would
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBridge, MODES } from '../core/bridge.mjs';
import { createDriveCore, FRAME_FIELDS } from '../core/drive-core.mjs';
import { runMs } from '../core/fare-run.mjs';
import { FACE_COLORS } from '../core/bump-meter.mjs';
import { FACES, faceSvg, BUMP_SVG } from '../../waterfront/bumps/faces.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { gameFareRun } from './game-fare-run.mjs';
import { STORE_KEY } from '../../waterfront/sticky/store.mjs';
import { SHIFT } from '../../waterfront/sticky/fare-run.mjs';
import { tourInput } from '../../waterfront/journey.mjs';
import { DT } from '../../src/sim/contract.ts';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const peopleText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
/** The game's own guide asks for this pace (main.js step, tour mode). */
const GAME_PACE = 23.8;
const RUN = FRAME_FIELDS.indexOf('run');

/** The player's own hands on the wheel, toward the fare's stop (or on along the course) at a city pace. */
function byHand(core, pace = 13) {
  const way = core.navigation, car = core.car, near = way.nearest(car.x, car.z);
  const goal = core.shift.target() ?? way.at(Math.min(way.length - 4, near.s + 400), way.lane(near.s));
  const d = tourInput(way, car, near, goal, core.shift.standStill() ? 0 : pace);
  const braking = d.brake > 0.05;
  return core.step({ throttle: braking ? (car.speed > 0.4 ? -d.brake : 0) : d.throttle, steer: d.steer, handbrake: braking && car.speed <= 0.4 ? 1 : 0 });
}

test('the fare run is the game\'s own pages\' on every tick of a shift driven by hand: the shift, the ride box, the show, the riders offered, the tips, the let-out and the end', () => {
  const wall = 1.8e12;
  const core = createDriveCore(sliceText, { traffic: true });
  core.populate(peopleText);
  core.startShift({ wall });
  const page = gameFareRun(() => core.fareRunLook(), runMs(core.frame().tick, DT), { count: (t) => core.bumpMeter()?.count(t) ?? null, tip: (t) => core.bumpMeter()?.tip(t) ?? null });
  const asks = [], offers = [], pays = [], cues = [], kept = {}, letOuts = [];
  let tick = core.frame().tick, compared = 0, panels = 0, rides = 0, shownTip = 0, secondShift = null, overAt = null, presses = 0, pressedAt = null;
  const near = (a, b, why) => assert.deepEqual(a, b, why);
  // (the player's presses come between two ticks: the core and the pages both see them at the next)
  for (let i = 0; i < 12; i++) { byHand(core); tick++; page.frame(runMs(tick, DT)); }
  assert.equal(core.requestFare(), true, 'the first rider asked for (E)');
  for (const limit = tick + 60 * 60 * 14; tick < limit && (overAt === null || tick < overAt + 300);) {
    // After three rides paid the fourth, offered just ahead, is let out with the same key past its
    // first moment (main.js requestRider); the shift ends with no card. The next press begins
    // another, which runs to its end.
    if (pays.length >= 3 && !letOuts.length && core.shift.target() && pressedAt === null) pressedAt = tick + 120;
    if (pressedAt !== null && tick === pressedAt) { core.requestFare(); presses++; }
    if (letOuts.length && secondShift === null && !core.shift.target() && tick > letOuts[0] + 200) { assert.equal(core.requestFare(), true, 'a rider asked for again'); secondShift = tick; }
    byHand(core);
    tick++;
    for (const e of core.takeEvents()) {
      if (e.type === 'store') kept[e.key] = e.text;
      // (main.js letRiderOut: `globalThis.__sticky?.stopShift?.()`, in the game's frame before the sticky's)
      if (e.type === 'fare' && e.phase === 'cancelled') { letOuts.push(tick); page.run(() => page.sticky.stopShift()); }
      if (e.type !== 'run') continue;
      cues.push({ tick, ...e });
      if (e.cue === 'ask') asks.push({ ms: runMs(tick, DT), found: e.found });
      if (e.cue === 'offer') offers.push({ ms: runMs(tick, DT), found: e.found });
      if (e.cue === 'pay') pays.push({ tick, ...e });
      if ((e.cue === 'card' || e.cue === 'note') && secondShift !== null && overAt === null) overAt = tick;
    }
    page.frame(runMs(tick, DT));
    const mine = core.fareRunInfo(), text = core.fareRunText(), theirs = page.sticky.info();
    const { gaveUp, ...shift } = mine.shift;
    near(shift, theirs.shift, `tick ${tick}: the shift`);
    assert.equal(gaveUp, theirs.gaveUp, `tick ${tick}: the rides given up`);
    const show = page.lively.info();
    near(mine.show, { stage: show.stage, trip: show.trip, count: show.count, cues: show.cues, sounds: show.sounds, paid: show.paid }, `tick ${tick}: the show`);
    const panel = page.panel();
    if (!text.panel) assert.equal(panel, null, `tick ${tick}: the panel hidden`);
    else {
      panels++;
      if (text.panel.ride) {
        rides++;
        const { cash, combo, times, clock, level, share, move, mood } = text.panel;
        near({ ride: true, cash, combo, times, clock, level, share, move, mood }, panel, `tick ${tick}: the ride box`);
      } else near({ ride: false, combo: text.panel.combo, move: text.panel.move }, panel, `tick ${tick}: the move just made`);
    }
    const shown = page.shown();
    near(text.caption, shown.caption, `tick ${tick}: the caption`);
    near(text.tip && { text: text.tip.text, small: text.tip.small, colour: text.tip.face ? FACE_COLORS[text.tip.face] : null }, shown.tip, `tick ${tick}: the tip pop`);
    near(text.rating, shown.rating, `tick ${tick}: the rating`);
    near(text.next?.text ?? null, shown.next, `tick ${tick}: the next fare's tag`);
    near(text.note ? { kicker: text.note.kicker, title: text.note.title, line: text.note.line } : null, page.note(), `tick ${tick}: the note at the top`);
    if (text.tip && !shownTip) { assert.equal(shown.bills, text.tip.bills, 'the notes flying off the first tip'); shownTip = tick; }
    // (the frame's run column: on while a shift is, over while its card is up)
    assert.equal(core.frame().run, theirs.shift.on ? 1 : page.card() ? 2 : 0, `tick ${tick}: the run's column`);
    compared++;
  }
  assert.ok(overAt, `the second shift ended (${tick} ticks, ${pays.length} paid, let out at ${letOuts})`);
  assert.deepEqual(page.warnings, [], 'neither page caught a fault');
  assert.deepEqual(page.nudges, [], 'no ride along to put back');
  // The riders the pages asked for and offered are the ones the core did, at the same moments. (One
  // that books a ride has already booked it in the core by the time the pages look, as the world is
  // the core's: the pages then find the stop marked and call for none, so only the calls that found
  // no one are theirs too.)
  near(asks.filter((a) => !a.found).map((a) => a.ms), page.asks, 'the asks that found no one');
  near(offers.filter((a) => !a.found).map((a) => a.ms), page.nexts, 'the offers that found no one');
  assert.ok(offers.filter((o) => o.found).length >= 3, `the next rider offered just ahead after each pay (${JSON.stringify(offers)})`);
  // (the same key let the fourth rider out: no pay, no card, the shift off)
  assert.equal(presses, 1);
  assert.ok(letOuts.length >= 1 && cues.some((c) => c.cue === 'stop' && c.tick === letOuts[0]), `the shift stopped as the rider was let out (${letOuts})`);
  // The tips paid into the wallet under their own ids, and the rides in a row paid more.
  near(pays.filter((p) => p.extra).map((p) => ({ id: 'sticky:' + p.trip, cents: p.extra })), page.adjusts.map(({ id, cents }) => ({ id, cents })));
  assert.ok(pays.some((p) => p.row > 0 && p.rowPay > 1), `a ride in a row paid more (${JSON.stringify(pays.map((p) => [p.row, p.rowPay, p.late]))})`);
  // The end and the record kept.
  near(core.fareRunResult() && (({ line, title, best, fares }) => ({ line, title, best, fares }))(core.fareRunResult()), page.card());
  const mineKept = JSON.parse(kept[STORE_KEY]), theirs = JSON.parse(page.kept.get(STORE_KEY));
  near(mineKept.bestShift, theirs.bestShift);
  near(mineKept.shifts.map(({ cents, fares }) => ({ cents, fares })), theirs.shifts.map(({ cents, fares }) => ({ cents, fares })));
  assert.equal(mineKept.shifts.at(-1).at, wall + runMs(overAt, DT), 'the record stamped with the app\'s clock and the shift\'s time');
  const kinds = new Set(cues.map((c) => c.cue));
  for (const k of ['begin', 'hop-in', 'caption', 'pay', 'tip', 'rating', 'offer', 'stop']) assert.ok(kinds.has(k), `the run's ${k}`);
  assert.ok(rides > 600, `the ride box up while riders rode (${rides} ticks)`);
  console.log(`fare run beside the game's pages: ${compared} ticks, ${pays.length} paid, let out at ${letOuts}, second shift from ${secondShift} to ${overAt}; ${panels} panel ticks; offers ${offers.length} (${offers.filter((o) => o.found).length} found)`);
});

test('the dashboard hides the game\'s trip meter while the run is on, the app\'s end of a drive ends a run still on, and the ride along puts its card away', () => {
  const bridge = createBridge(sliceText, { traffic: true });
  bridge.populate(peopleText);
  assert.equal(JSON.parse(bridge.startShift('', 0)) !== null, true);
  assert.equal(JSON.parse(bridge.fareRunResult()), null);
  assert.equal(JSON.parse(bridge.endFareRun()), null, 'no run begun: nothing to end');
  // (the bump meter's drawings are the game's own SVG text, bumps/faces.mjs)
  const drawings = JSON.parse(bridge.bumpDrawings());
  assert.deepEqual(Object.keys(drawings.faces), FACES);
  for (const face of FACES) assert.equal(drawings.faces[face], faceSvg(face));
  assert.deepEqual(drawings.colours, FACE_COLORS);
  assert.equal(drawings.sign, BUMP_SVG);
  assert.equal(bridge.bumpText(), 'null', 'no box before a rider is aboard');
  let onAt = null, metered = 0;
  for (let tick = 1; tick <= 60 * 50; tick++) {
    const f = bridge.tick(MODES.assist, GAME_PACE, 0, 0, 0, 0);
    const kept = JSON.parse(bridge.events()).filter((e) => e.type === 'store');
    if (f[RUN] === 1 && onAt === null) onAt = tick;
    const text = JSON.parse(bridge.fareText());
    if (f[RUN] === 1) assert.equal(text.meter, null, 'the trip meter hidden under the run\'s panel');
    else if (text.meter) metered++;
    assert.ok(kept.every((e) => e.key !== STORE_KEY), 'no record kept before the shift ends');
  }
  assert.ok(onAt !== null && onAt < 60, `the run begun with the first fare offered (${onAt})`);
  const card = JSON.parse(bridge.endFareRun());
  assert.match(card.title, /^Shift total \$\d+$/);
  assert.match(card.line, /^\d+ fares? · \d+:\d\d$/);
  assert.ok(card.cents > 0, `the first ride paid (${card.cents})`);
  assert.equal(card.best, 'New best!', card.best);
  assert.deepEqual(JSON.parse(bridge.fareRunResult()), card);
  const kept = JSON.parse(bridge.events()).filter((e) => e.type === 'store' && e.key === STORE_KEY);
  assert.equal(kept.length, 1, 'the record kept as the run ends');
  assert.equal(JSON.parse(kept[0].text).shifts.length, 1);
  // (and the ride along puts the card away at once, sticky/fare-run.mjs shiftCardLeaves: `g.mode === 'tour'`)
  assert.notEqual(bridge.tick(MODES.assist, GAME_PACE, 0, 0, 0, 0)[RUN], 2);
  assert.ok(JSON.parse(bridge.events()).some((e) => e.type === 'run' && e.cue === 'card-gone'), 'the card put away');
  assert.equal(JSON.parse(bridge.fareRunResult()), null);
  assert.equal(JSON.parse(bridge.fareRunText()).panel, null);
  assert.ok(SHIFT.fares === 5 && SHIFT.seconds === 300, 'five fares or five minutes');
  // (a new shift on that record: its best stands)
  bridge.startShift(JSON.stringify({ [STORE_KEY]: kept[0].text }), 0);
  for (let tick = 0; tick < 30; tick++) bridge.tick(MODES.assist, GAME_PACE, 0, 0, 0, 0);
  const again = JSON.parse(bridge.endFareRun());
  assert.equal(again.best, 'Best ' + card.title.replace('Shift total ', ''));
});
