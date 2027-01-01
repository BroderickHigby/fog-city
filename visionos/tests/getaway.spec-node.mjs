// The getaway after the opening race, as the web game runs it (issue 720, the loop's second game): sticky/index.js hears the opening
// race's line and, once finish/ has shown the place, offers the list after the race (race-end/, offerAfterOpening over offer.mjs
// endOffer): the getaway first and lit, starting by itself after AFTER_OPENING_S. missions/run.mjs runs getaway/mission.js: a stranger
// runs up and jumps in (missions/hop-in.mjs; one under way has them on the seat already), the card holds a standing car, "Drive!",
// and four black cars of the board's security, borrowed from the traffic (missions/chase/cars.js), hunt the cab with rams, spike
// strips and grabs at the bag while it stands. When it ends, sticky's run card: the loop's clock (or Caught), its stars and rows.
// Held to the game here, on the drive's own streets with the core running the game's modules:
//   the list     opens SHOW_S after the line, its rows endList's over the drive's courses, its count createEndChoice's, the pad's
//                presses as race-end/view.js takes them
//   the start    rolling (over ROLL_V) the rider is in at once; standing, the stranger runs to the door, the door opens and shuts,
//                they sit, and the card holds the car whatever the pedals say
//   the hunt     the hunters are the traffic's own cars, lent, in chase/index.js's paint, three light-bar boxes each; lost one by one
//   the end      away: three stars and the bag paid; standing: $100 each grabS until the bag is empty, Caught; the run card after
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDriveCore } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { AFTER_OPENING_S, ROLL_V, hexColor } from '../core/getaway.mjs';
import { SHOW_S, followStreet } from '../../waterfront/finish/look.mjs';
import { GAME } from '../../waterfront/getaway/rules.mjs';
import { createEndChoice, endList } from '../../waterfront/race-end/choice.mjs';
import { prizeFor, dollars, ladderOf } from '../../waterfront/race/ladder.mjs';
import { followOnId } from '../../waterfront/race/next-course.mjs';
import { miles } from '../../waterfront/units.mjs';
import { clock as runClock } from '../../waterfront/sticky/presidio-run.mjs';
import { ordinal } from '../../waterfront/multiplayer/protocol.mjs';
import { DT } from '../../src/sim/contract.ts';
import { RACE_PHASES } from '../core/race-session.mjs';
import { TIMING } from '../../waterfront/race/state.mjs';

/** race-end/offer.mjs's challenges: `playground?.nearest?.(car.x, car.z, 40)` as { id, kind, name, meters }, nearest first (index.js nearest). */
const challengesNear = (core, at) => core.playgroundInfo().markers.map((m) => ({ id: m.id, kind: m.kind, name: m.name, meters: Math.hypot(m.x - at.x, m.z - at.z) }))
  .sort((a, b) => a.meters - b.meters);

const text = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
// (missions/chase/index.js: `const MODELS = Object.freeze(['utility-suv', 'bay-crossover', 'cargo-van', 'service-van', 'surf-wagon']), PAINT = '#0a0b0d';`)
const HUNTER_MODELS = ['utility-suv', 'bay-crossover', 'cargo-van', 'service-van', 'surf-wagon'], HUNTER_PAINT = '#0a0b0d';
// (run.mjs begins a mission's file by `Promise.resolve().then(row.load).then(file.start)`: JavaScriptCore runs those jobs as each call
// into it returns, Node once the test lets it)
const settle = () => new Promise(setImmediate);

/** The game's own count over the list: open with AFTER_OPENING_S, one step a tick from the opening tick, the presses at `presses`. */
function countedStart(listAt, presses = []) {
  const c = createEndChoice();
  c.open('opening:1', ['getaway', 'crissy', 'next'], { pick: 'getaway', autoS: AFTER_OPENING_S });
  for (let t = listAt; t < listAt + 60 * 60; t++) {
    for (const [at, d] of presses) if (at === t) c.move(d, AFTER_OPENING_S);
    if (c.step(DT)) return t;
  }
  return -1;
}

/** Splits the packed things (drive-core getawayThings) into boxes, streaks, puffs and the painted cars. */
function unpack(n) {
  const [b, s, p] = n;
  let at = 3;
  const take = (count, size) => { const out = []; for (let i = 0; i < count; i++, at += size) out.push(n.slice(at, at + size)); return out; };
  const boxes = take(b, 14), streaks = take(s, 14), puffs = take(p, 12);
  const painted = take(n[at++], 4);
  return { boxes, streaks, puffs, painted };
}

test('after the opening race the list offers the getaway, which starts by itself: one cab gets away from the black cars, one that stands is caught', { timeout: 1_200_000 }, async () => {
  const cores = [createDriveCore(text, { traffic: true }), createDriveCore(text, { traffic: true })];
  for (const core of cores) core.startRace({ rivals: 3, seed: 1 });
  let finish = null;
  for (let t = 0; t < 60 * 60 * 6 && !finish; t++) {
    const batches = cores.map((core) => { core.stepRaceDriver(); return core.takeEvents(); });
    assert.deepEqual(batches[1].map((e) => e.type), batches[0].map((e) => e.type), 'the two races are alike');
    for (const e of batches[0]) if (e.type === 'finish') finish = e;
  }
  assert.ok(finish && finish.how === 'line', 'the opening race was finished at its line');
  assert.equal(cores[0].loopRun().phase, 'race', 'the loop\'s clock runs from the green light (sticky beginRun)');

  // `away` drives on along its street with the gas down; `still` lets the car ease off and stand (finish/ easeOff), and has a press of
  // the list's pad 1 s after it opens, down and up again: the count starts again for the getaway lit once more
  const [away, still] = cores, wayAt = away.traffic.wayAt;
  const runs = cores.map(() => ({ listAt: -1, list: null, cardAt: -1, goAt: -1, overAt: -1, over: null, pay: null, card: null, flashes: [], voices: [], rolling: null,
    inAtCard: null, inAtGo: null, door: 0, runner: 0, held: 0, lent: new Set(), most: 0, bars: [] }));
  let pressAt = -1;
  for (let k = 0; k < 60 * 120 && !(runs[0].card && runs[1].card); k++) {
    for (const [n, core] of cores.entries()) {
      const r = runs[n];
      if (r.card) continue;
      const v0 = core.getawayView();
      let input = {};
      if (core === away) input = { throttle: 0.8, steer: followStreet(core.car, wayAt) };
      // (under the start card the standing cab's player floors it: the card holds the car)
      else if (v0?.phase === 'card') input = { throttle: 1 };
      if (core === still && pressAt === k) {
        assert.equal(core.raceEndPad(0, 0, 0, 1), true, 'the list takes the press');
        assert.notEqual(core.raceEndList().lit, 'getaway');
        assert.equal(core.raceEndPad(0, 0, 1, 0), true);
        assert.equal(core.raceEndList().lit, 'getaway');
        assert.equal(core.raceEndList().left, AFTER_OPENING_S, 'race-end/view.js pad: the count starts again for the one lit');
      }
      const f = core.step(input);
      await settle();
      const events = core.takeEvents();
      for (const e of events) {
        if (e.type === 'race-end' && e.go === 'list') {
          r.listAt = k; r.list = core.raceEndList(); r.listCar = { x: core.car.x, z: core.car.z };
          if (core === still) pressAt = k + 60;
        }
        if (e.type === 'mission-card') { r.cardAt = k; r.rolling = Math.abs(core.car.speed) > ROLL_V; r.inAtCard = core.getawayView().rider?.in ?? null; assert.equal(e.name, 'Getaway driver'); }
        if (e.type === 'mission-go') { r.goAt = k; r.inAtGo = core.getawayView().rider?.in ?? null; }
        if (e.type === 'mission-flash') r.flashes.push([k, e.text]);
        if (e.type === 'voice-line') r.voices.push([k, e.voice, e.text]);
        if (e.type === 'mission-over') { r.overAt = k; r.over = e; }
        if (e.type === 'mission-pay') r.pay = e;
        if (e.type === 'run-card' && !e.clear) r.card = e;
      }
      const v = core.getawayView();
      if (v?.phase === 'card') {
        if (core === still) { assert.equal(f.throttle, 0, `tick ${k}: the card holds the car`); r.held++; }
        // (one under way drives on under its card: run.mjs holds only a car that began standing)
        else assert.equal(f.throttle, input.throttle, `tick ${k}: the cab under way drives on`);
        r.door = Math.max(r.door, f.door);
        r.runner = Math.max(r.runner, v.people.length);
      }
      if (v?.live) {
        const things = unpack(core.getawayThings());
        for (const [index, ...paint] of things.painted) {
          const car = core.traffic.vehicles[index];
          assert.ok(car.lent?.drive, 'a hunter is a car of the traffic, lent to the chase');
          assert.ok(HUNTER_MODELS.includes(car.model.id), `a hunter drives one of chase/index.js's models (${car.model.id})`);
          assert.deepEqual(paint, hexColor(HUNTER_PAINT), 'in the chase\'s black');
          r.lent.add(index);
        }
        r.most = Math.max(r.most, things.painted.length);
        // (a car lent this tick has its bar from the chase's next draw; and chase/index.js hides the bar of a hunter whose
        // car the traffic no longer steps, `!m.v.active`: since main 00232d1e the last one left, blind to the cab that got
        // away, drives on out there without it)
        if (!r.flashes.some(([, t]) => t.startsWith('-$')) && things.painted.length === r.lastLent) r.bars.push([things.boxes.length, things.painted.filter(([index]) => core.traffic.vehicles[index].active).length]);
        r.lastLent = things.painted.length;
      }
    }
  }

  // The list: SHOW_S after the line, the getaway first and lit, then endList's rows over the drive's courses
  for (const r of runs) assert.equal(r.listAt, Math.round(SHOW_S / DT) - 1, 'the list once the place has had the screen (sticky noteFinish)');
  const info = still.info();
  const rows = runs[1].list.rows.map(({ id, group, label, note }) => ({ id, group, label, note }));
  assert.equal(runs[1].list.lit, 'getaway');
  assert.equal(runs[1].list.left, AFTER_OPENING_S - DT, 'counted from the tick it opened');
  assert.deepEqual(rows[0], { id: 'getaway', group: 'next', label: 'Getaway', note: 'Right here' });
  // (since Jan 1 the calm ride's row under it, sticky/index.js offerAfterOpening, issue 911: the opening race is the Ferry Building's)
  assert.deepEqual(rows[1], { id: 'crissy', group: 'next', label: 'Passenger at Crissy Field', note: 'A calm ride to Fort Point · the Presidio' });
  const ladder = ladderOf(info.courses), next = followOnId({ next: null, current: info.race.course, ladder });
  const races = (at) => info.courses.map((c) => ({ id: c.id, name: c.name, level: c.level, prize: c.level ? dollars(prizeFor(1, c.level)) : '', miles: miles(c.length), laps: c.laps,
    meters: Math.hypot(c.start.x - at.x, c.start.z - at.z), best: '' }));
  const want = endList({ first: [{ id: 'getaway', label: 'Getaway', note: 'Right here' }, { id: 'crissy', label: 'Passenger at Crissy Field', note: 'A calm ride to Fort Point · the Presidio' }], races: races(runs[1].listCar), next, again: true, challenges: challengesNear(still, runs[1].listCar) });
  assert.deepEqual(rows, want.map(({ id, group, label, note }) => ({ id, group, label, note })), 'endList\'s rows: the next race, this one again, every other course of the drive by distance, the challenges close by');
  // (the drive's courses besides the opening run: the Fisherman's Wharf stake race, docs: visionos-courses; it is the next race too;
  // then one challenge of each kind, nearest first: the time trial from Pier 39 and the Embarcadero's speed trap)
  const tried = rows.filter((c) => c.id.startsWith('try:'));
  assert.ok(info.courses.length >= 1 && rows.length === 3 + info.courses.length + tried.length, rows.map((c) => c.id).join(', '));
  assert.deepEqual(tried.map((c) => c.id), ['try:tt-pier39-ghirardelli', 'try:trap-embarcadero'], 'the nearest of each kind');

  // The start: the game's count, from the list's tick (and again from the press)
  assert.equal(runs[0].cardAt, countedStart(runs[0].listAt), 'the getaway starts by itself after AFTER_OPENING_S');
  assert.equal(runs[1].cardAt, countedStart(runs[1].listAt, [[pressAt, 1], [pressAt, -1]]), 'and after the press, AFTER_OPENING_S from the press');
  assert.equal(runs[0].rolling, true, 'the cab that drives on is under way as it begins');
  assert.equal(runs[0].inAtCard, 1, 'so the stranger has been on the seat all along (hop-in.mjs `rolling`)');
  assert.equal(runs[1].rolling, false);
  assert.equal(runs[1].inAtCard, 0, 'the standing cab\'s stranger is not here yet');
  assert.equal(runs[1].runner, 1, 'they run up beside the cab, one of the street\'s people');
  assert.ok(runs[1].door === 1, 'the passenger door opens wide for them');
  assert.equal(runs[1].inAtGo, 1, 'and they sit before "Drive!"');
  assert.ok(runs[1].held > 60, `the card held the floored car for ${runs[1].held} ticks`);
  assert.ok(runs.every((r) => r.goAt > r.cardAt));
  assert.ok(runs.every((r) => r.voices.some(([, voice, line]) => voice === 'passenger' && line === 'Drive! Drive! Drive!')), 'the passenger\'s first line');

  // The hunt: the traffic's cars, four of them at most, three boxes of light bar each
  for (const r of runs) {
    assert.ok(r.most >= 3 && r.most <= GAME.cars, `${r.most} hunters at once`);
    const odd = r.bars.filter(([boxes, cars]) => boxes !== 3 * cars);
    assert.ok(r.bars.length > 0 && odd.length === 0, `a light bar of three on each hunter, nothing else in the street yet (${JSON.stringify(odd.slice(0, 5))} of ${r.bars.length}; ${JSON.stringify(r.bars.slice(0, 3))})`);
  }

  // Away: lost one by one, three stars, the bag paid, the loop's clock on the card with a new best
  const won = runs[0];
  assert.ok(won.flashes.filter(([, t]) => t === 'Lost one!').length >= 3, 'lost one by one');
  assert.deepEqual({ won: won.over.won, title: won.over.title, stars: won.over.stars, cents: won.over.cents }, { won: true, title: 'You lost them!', stars: 3, cents: GAME.bag * 100 });
  assert.equal(won.over.lines[0], '$' + GAME.bag + ' left in the bag');
  assert.deepEqual({ cents: won.pay.cents, text: won.pay.text }, { cents: GAME.bag * 100, text: '+$' + GAME.bag });
  assert.equal(won.card.title, runClock(away.loopRun().result.seconds), 'the loop\'s clock, from the green light to the getaway\'s end');
  assert.equal(won.card.best, 'New best');
  assert.equal(won.card.starCount, 3);
  assert.deepEqual(won.card.buttons, ['again', 'free']);
  assert.deepEqual(won.card.rows[0], ['Race', ordinal(finish.place) + ' of 4']);
  assert.equal(away.runCardPress('again'), true);
  assert.ok(away.takeEvents().some((e) => e.type === 'race-end' && e.go === 'again'), 'Race again: the app starts the opening race once more');
  assert.equal(away.runCard(), null);

  // Standing: "Go, go, go!", $100 each grabS, Caught when the bag is empty; nothing paid; Try again on the card
  const caught = runs[1], grabs = caught.flashes.filter(([, t]) => t === '-$' + GAME.grab).map(([k]) => k);
  assert.equal(grabs.length, GAME.bag / GAME.grab, 'the bag emptied $100 at a time');
  const gaps = grabs.slice(1).map((k, i) => k - grabs[i]);
  assert.ok(gaps.every((g) => Math.abs(g - GAME.grabS / DT) <= 1), `one grab each ${GAME.grabS} s (${gaps.join(', ')} ticks)`);
  assert.ok(caught.flashes.some(([, t]) => t === 'Go, go, go!'));
  assert.deepEqual({ won: caught.over.won, title: caught.over.title, stars: caught.over.stars, cents: caught.over.cents }, { won: false, title: 'Caught!', stars: 0, cents: 0 });
  assert.equal(caught.overAt, grabs.at(-1));
  assert.equal(caught.pay, null);
  assert.equal(caught.card.title, 'Caught');
  assert.equal(caught.card.best, '');
  assert.deepEqual(caught.card.buttons, ['retry', 'again', 'free']);
  assert.equal(still.runCardPress('retry'), true);
  let again = -1;
  for (let k = 0; k < 120 && again < 0; k++) {
    still.step({});
    await settle();
    if (still.takeEvents().some((e) => e.type === 'mission-card')) again = k;
  }
  assert.ok(again >= 0, 'Try again: the getaway once more, from right here');
  console.log(JSON.stringify({ line: finish.tick ?? null, list: runs[0].listAt, starts: runs.map((r) => r.cardAt), go: runs.map((r) => r.goAt), over: runs.map((r) => r.overAt),
    grabs, card: [won.card.title, caught.card.title], lent: runs.map((r) => [...r.lent]), retry: again }));
});

test('after a course of the list the list after a race stands beside its result card; taken or closed, and the drive goes on past the race', { timeout: 1_200_000 }, async () => {
  // main.js raceEndFrame: race.afterRace() once the result card is up (race/state.mjs: TIMING.banner after the line), the list offered
  // with endOffer over the drive's courses, `stays: true`, no count (no trainer rider); closed (`drive`), race.stop() puts the card away.
  // race/index.js after a course: the result goes by itself after TIMING.result; the game's drive goes on past the line all along.
  const cores = [createDriveCore(text, { traffic: true }), createDriveCore(text, { traffic: true })];
  for (const core of cores) core.startRace({ course: 'wharf', rivals: 3, seed: 7 });
  let finish = null;
  for (let t = 0; t < 60 * 60 * 5 && !finish; t++) {
    const batches = cores.map((core) => { core.stepRaceDriver(); return core.takeEvents(); });
    for (const e of batches[0]) if (e.type === 'finish') finish = e;
  }
  assert.ok(finish && finish.how === 'line', 'the wharf race was finished at its line');
  // nobody at the wheel after the line: finish/'s ease-off brings the cab to a stand; `taken` takes Race again from the list, `closed`
  // closes it with the pad's B
  const [taken, closed] = cores;
  const runs = cores.map(() => ({ resultAt: -1, listAt: -1, list: null, listCar: null, next: null, finished: 0, asked: null, leaveAt: -1, endAt: -1 }));
  for (let k = 0; k < 60 * 16; k++) {
    for (const [n, core] of cores.entries()) {
      const r = runs[n];
      const f = core.step({});
      await settle();
      r.finished = Math.max(r.finished, f.finished);
      if (f.racePhase === RACE_PHASES.result && r.resultAt < 0) r.resultAt = k;
      for (const e of core.takeEvents()) {
        if (e.type === 'race-end' && e.go === 'list') {
          r.listAt = k; r.list = core.raceEndList(); r.listCar = { x: core.car.x, z: core.car.z };
          r.next = followOnId({ next: core.race.resultNext(), current: 'wharf', ladder: ladderOf(core.info().courses) });
          assert.equal(core.race.resultUp(), true, 'beside the result card');
          if (core === taken) { assert.equal(core.raceEndPick('again'), true); r.asked = core.takeEvents().find((x) => x.type === 'race-end' && x.go !== 'list') ?? null; }
          else { assert.equal(core.raceEndPad(0, 0, 0, 0, 0, 1), true, 'the pad\'s B closes the list'); r.closedAt = k; }
        }
        // (race-session.mjs: the race's own 'end', handed on as 'race-end' with no `go`)
        if (e.type === 'race-end' && e.go === undefined) r.endAt = k;
        if (e.type === 'leave') r.leaveAt = k;
      }
    }
  }
  for (const r of runs) {
    assert.equal(r.listAt, r.resultAt, 'the list as the result card comes up');
    assert.ok(Math.abs(r.resultAt - (TIMING.banner - 1)) <= 1, `the banner first, TIMING.banner from the line (result on tick ${r.resultAt} after it)`);
    assert.equal(r.finished, 0, 'a course race ends no drive');
  }
  const info = taken.info();
  const races = (at) => info.courses.map((c) => ({ id: c.id, name: c.name, level: c.level, prize: c.level ? dollars(prizeFor(1, c.level)) : '', miles: miles(c.length), laps: c.laps,
    meters: Math.hypot(c.start.x - at.x, c.start.z - at.z), best: '' }));
  const r0 = runs[0];
  const want = endList({ races: races(r0.listCar), now: 'wharf', next: r0.next, again: true, challenges: challengesNear(taken, r0.listCar) });
  assert.deepEqual(r0.list.rows.map(({ id, group, label }) => ({ id, group, label })), want.map(({ id, group, label }) => ({ id, group, label })),
    'endList\'s rows over the drive\'s courses: this race again, the next and the others');
  assert.equal(r0.list.lit, want[0].id, 'the first lit');
  assert.equal(r0.list.left, null, 'nothing starts by itself');
  assert.ok(r0.list.key.startsWith('race:'));
  assert.deepEqual(r0.asked, { type: 'race-end', go: 'race', id: 'wharf' }, 'Race again: the app starts the course anew');
  // taken: the result card stays its TIMING.result, then goes by itself; closed: the card goes with the list, at once
  assert.equal(runs[0].endAt - runs[0].resultAt, TIMING.result, 'the result asks nothing and goes by itself');
  assert.equal(runs[1].endAt, runs[1].closedAt + 1, 'closed: race.stop(), the card gone with the list');
  for (const [n, core] of cores.entries()) {
    assert.equal(runs[n].leaveAt, runs[n].endAt, 'once the race is over it is left, in the tick it ended');
    assert.equal(core.race, null);
    assert.equal(core.raceEndList(), null);
  }
  // and the drive goes on in the street
  const from = { x: closed.car.x, z: closed.car.z };
  let most = 0;
  for (let k = 0; k < 60 * 5; k++) { const f = closed.step({ throttle: 0.6, steer: followStreet(closed.car, closed.traffic.wayAt) }); await settle(); closed.takeEvents(); most = Math.max(most, f.finished); }
  assert.equal(most, 0);
  assert.ok(Math.hypot(closed.car.x - from.x, closed.car.z - from.z) > 20, 'the cab drives on');
  console.log(JSON.stringify({ line: finish.tick ?? null, result: runs.map((r) => r.resultAt), list: runs.map((r) => r.listAt), rows: r0.list.rows.map((c) => c.id), end: runs.map((r) => r.endAt) }));
});
