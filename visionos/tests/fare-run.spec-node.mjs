// The game's fare run round a taxi shift (visionos/core/fare-run.mjs): the web game's
// sticky/fare-run.mjs, combo.mjs, store.mjs and lively-fares/show.mjs run in the core as they are,
// and the glue the two page modules keep round them is mirrored there under a drift guard. Here it
// is held to those page modules themselves, untouched (sticky/index.js attachSticky and
// lively-fares/index.js attachLivelyFares on a stand-in page: tests/game-fare-run.mjs), fed what
// main.js would hand them after every tick of a shift:
//   tick by tick  the shift (on, its clock, the fares paid, the chain and multiplier, the fare in
//                 hand), the fare panel's words, the lively layer's stage and cues and what it puts
//                 up (the caption, the tip pop, the rating, the next fare's tag), the passengers
//                 asked for and the tips paid into the wallet, and at the end the card and the
//                 record kept
//   the dashboard the game's trip meter hidden while the run is on; the run's frame column; the app
//   and the end   ending a drive ends a run still on, as its own end would
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBridge, MODES } from '../core/bridge.mjs';
import { FRAME_FIELDS } from '../core/drive-core.mjs';
import { runMs, FARE_RUN } from '../core/fare-run.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { gameFareRun } from './game-fare-run.mjs';
import { STORE_KEY } from '../../waterfront/sticky/store.mjs';
import { SHIFT } from '../../waterfront/sticky/fare-run.mjs';
import { DT } from '../../src/sim/contract.ts';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const peopleText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
/** The game's own guide asks for this pace (main.js step, tour mode). */
const GAME_PACE = 23.8;
const RUN = FRAME_FIELDS.indexOf('run');

/** A shift with the people, the game's own pages beside it from its first tick. */
function shiftWithPages(wall = 1.8e12) {
  const bridge = createBridge(sliceText, { traffic: true });
  bridge.populate(peopleText);
  bridge.startShift('', wall);
  const core = bridge.core;
  const page = gameFareRun(() => core.fareRunLook(), runMs(0, DT));
  return { bridge, core, page };
}

test('the fare run is the game\'s own pages\' on every tick of a shift: the shift, the panel, the show, the asks and the tips', () => {
  const { bridge, core, page } = shiftWithPages();
  const asks = [], pays = [], cues = [], kept = {};
  let tick = 0, firstPay = null, manualFrom = null, cancelled = null, overAt = null, panels = 0, shownTip = 0, compared = 0;
  const near = (a, b) => assert.deepEqual(a, b);
  for (; tick < 60 * 60 * 12 && (overAt === null || tick < overAt + 600);) {
    // The assisted driver at the game's pace; after the first ride is paid the player's own hands
    // for fifteen seconds (main.js mode 'driver': the sticky asks for the next passenger itself
    // 1.4 s on), a ride asked for by the player (E) and given up, and then the assisted driver again.
    const manual = manualFrom !== null && tick < manualFrom + 900;
    // (the player's presses come between two ticks: the core and the pages both see them at the next)
    if (manual && tick === manualFrom + 200 && !core.shift.target()) bridge.requestFare(0);
    if (manual && cancelled === null && core.shift.target() && tick > manualFrom + 260) { assert.equal(bridge.cancelFare(), 1); cancelled = tick; }
    const frame = manual ? bridge.tick(MODES.digital, 0) : bridge.tick(MODES.assist, GAME_PACE, 0, 0, 0, 0);
    tick++;
    for (const e of JSON.parse(bridge.events())) {
      if (e.type === 'store') kept[e.key] = e.text;
      if (e.type !== 'run') continue;
      cues.push({ tick, ...e });
      if (e.cue === 'ask') asks.push({ ms: runMs(tick, DT), found: e.found });
      if (e.cue === 'pay') { pays.push(e); if (firstPay === null) { firstPay = tick; manualFrom = tick; } }
      if (e.cue === 'card' && overAt === null) overAt = tick;
    }
    page.frame(runMs(tick, DT));
    const mine = core.fareRunInfo(), text = JSON.parse(bridge.fareRunText());
    near(mine.shift, page.sticky.info().shift, `tick ${tick}: the shift`);
    const show = page.lively.info();
    near(mine.show, { stage: show.stage, trip: show.trip, count: show.count, cues: show.cues, sounds: show.sounds, paid: show.paid }, `tick ${tick}: the show`);
    const panel = page.panel();
    if (!text.panel) assert.equal(panel, null, `tick ${tick}: the panel hidden`);
    else {
      panels++;
      const { fare, total, clock, word, urgent, combo, moves, mood } = text.panel;
      near({ fare, total, clock, word, urgent, combo, moves, mood }, panel, `tick ${tick}: the panel's words`);
    }
    const shown = page.shown();
    near(text.caption, shown.caption, `tick ${tick}: the caption`);
    near(text.tip && { text: text.tip.text, small: text.tip.small }, shown.tip, `tick ${tick}: the tip pop`);
    near(text.rating, shown.rating, `tick ${tick}: the rating`);
    near(text.next?.text ?? null, shown.next, `tick ${tick}: the next fare's tag`);
    if (text.tip && !shownTip) { assert.equal(shown.bills, text.tip.bills, 'the notes flying off the first tip'); shownTip = tick; }
    assert.equal(frame[RUN], core.fareRunInfo().shift.on ? 1 : overAt !== null ? 2 : 0);
    compared++;
  }
  assert.ok(overAt, `the shift's card came (${tick} ticks)`);
  assert.deepEqual(page.warnings, [], 'neither page caught a fault');
  assert.deepEqual(page.nudges, [], 'the ride along was never put back for standing still (not carried)');
  // The passengers the pages asked for are the ones the core asked for, at the same moments. (An
  // ask that books a ride has already booked it in the core by the time the pages look, as the
  // world is the core's: the pages then find the stop marked and ask for none, so only the asks that
  // found no one are theirs too; the times of the others are held to the pages' rule below.)
  near(asks.filter((a) => !a.found).map((a) => a.ms), page.asks);
  assert.ok(cancelled, `the ride the player asked for was given up (${JSON.stringify(asks)})`);
  const due = runMs(firstPay, DT) + FARE_RUN.askAfter;
  assert.ok(asks[0].ms >= due && asks[0].ms - DT * 1000 < due + 1e-6, `the next passenger asked for at the first frame 1.4 s after the first was paid (${asks[0].ms}, ${due})`);
  const again = asks.find((a) => a.ms > runMs(cancelled, DT));
  assert.ok(again && again.ms - asks[0].ms > FARE_RUN.askEvery && again.ms - asks[0].ms < FARE_RUN.askEvery + 20, `with none in hand, asked for again six seconds after the last (${JSON.stringify(asks)})`);
  assert.ok(again.found, 'and one found');
  // The tips paid into the wallet under their own ids.
  near(pays.filter((p) => p.extra).map((p) => ({ id: 'sticky:' + p.trip, cents: p.extra })), page.adjusts.map(({ id, cents }) => ({ id, cents })));
  assert.ok(pays.length >= 2 && pays.some((p) => p.multiplier > 1 && p.speedTip > 0), `rides paid with tips and the combo (${JSON.stringify(pays)})`);
  // The card and the record kept.
  near(core.fareRunResult() && (({ line, title, best, fares }) => ({ line, title, best, fares }))(core.fareRunResult()), page.card());
  const mineKept = JSON.parse(kept[STORE_KEY]), theirs = JSON.parse(page.kept.get(STORE_KEY));
  near(mineKept.bestShift, theirs.bestShift);
  near(mineKept.shifts.map(({ cents, fares }) => ({ cents, fares })), theirs.shifts.map(({ cents, fares }) => ({ cents, fares })));
  assert.equal(mineKept.shifts[0].at, 1.8e12 + runMs(overAt, DT), 'the record stamped with the app\'s clock and the shift\'s time');
  const kinds = new Set(cues.map((c) => c.cue));
  for (const k of ['begin', 'hop-in', 'caption', 'flourish', 'pay', 'tip', 'rating', 'parting', 'next', 'card']) assert.ok(kinds.has(k), `the run's ${k}`);
  console.log(`fare run beside the game's pages: ${compared} ticks, card at ${overAt} (${JSON.stringify(core.fareRunResult())}); asks ${JSON.stringify(asks.map((a) => Math.round(a.ms)))}; ${pays.length} paid, ${panels} panel ticks`);
});

test('the dashboard hides the game\'s trip meter while the run is on, and the app\'s end of a drive ends a run still on', () => {
  const bridge = createBridge(sliceText, { traffic: true });
  bridge.populate(peopleText);
  assert.equal(JSON.parse(bridge.startShift('', 0)) !== null, true);
  assert.equal(JSON.parse(bridge.fareRunResult()), null);
  assert.equal(JSON.parse(bridge.endFareRun()), null, 'no run begun: nothing to end');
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
  assert.match(card.line, /^\d+ fares · \d+:\d\d$/);
  assert.ok(card.cents > 0, `the first ride paid (${card.cents})`);
  assert.equal(card.best, 'New best!', card.best);
  assert.deepEqual(JSON.parse(bridge.fareRunResult()), card);
  const kept = JSON.parse(bridge.events()).filter((e) => e.type === 'store' && e.key === STORE_KEY);
  assert.equal(kept.length, 1, 'the record kept as the run ends');
  assert.equal(JSON.parse(kept[0].text).shifts.length, 1);
  assert.equal(bridge.tick(MODES.assist, GAME_PACE, 0, 0, 0, 0)[RUN], 2, 'its card up');
  assert.equal(JSON.parse(bridge.fareRunText()).panel, null);
  assert.ok(SHIFT.fares === 5 && SHIFT.seconds === 300, 'five fares or five minutes');
  // (a new shift on that record: its best stands)
  bridge.startShift(JSON.stringify({ [STORE_KEY]: kept[0].text }), 0);
  for (let tick = 0; tick < 30; tick++) bridge.tick(MODES.assist, GAME_PACE, 0, 0, 0, 0);
  const again = JSON.parse(bridge.endFareRun());
  assert.equal(again.best, 'Best ' + card.title.replace('Shift total ', ''));
});
