import assert from 'node:assert/strict';
import test from 'node:test';
import { createRaceState, stepRace, requestRace, startNow, stopRace, wasLeft, locked, brakesHeld, noticeOpen, leaveLabel, TIMING, GO_TICK, STAKE_CENTS, HZ } from './state.mjs';

/** Run ticks with one input; collect every event. */
function run(state, ticks, input = {}) {
  const events = [];
  for (let i = 0; i < ticks; i++) {
    const r = stepRace(state, typeof input === 'function' ? input(state, i) : input);
    state = r.state;
    events.push(...r.events);
  }
  return { state, events };
}
const types = (events) => events.map((e) => e.type);
/** Drive until the narrator has spoken, then honk once: the stake card. */
function offered() {
  let { state } = run(createRaceState(), 1, { driving: true });
  ({ state } = run(state, TIMING.narrateAfter + 2));
  assert.equal(state.narrated, true);
  assert.equal(noticeOpen(state), true);
  const r = stepRace(state, { horn: true });
  assert.equal(r.state.phase, 'offered');
  assert.ok(r.events.some((e) => e.type === 'caption' && /Want to race/.test(e.text)));
  return r.state;
}
function raceStarted() {
  let state = offered();
  ({ state } = run(state, 30));
  let r = stepRace(state, { horn: true });
  assert.equal(r.state.phase, 'grid');
  state = r.state;
  r = run(state, 2 * TIMING.fade + 1);
  assert.ok(types(r.events).includes('grid'));
  assert.equal(r.state.phase, 'countdown');
  return r.state;
}

test('the narrator speaks 2.5 s after the first driving input, once', () => {
  let { state, events } = run(createRaceState(), 1, { driving: true });
  ({ state, events } = run(state, TIMING.narrateAfter - 2));
  assert.equal(state.narrated, false);
  ({ state, events } = run(state, 3));
  assert.equal(state.narrated, true);
  assert.equal(events.filter((e) => e.type === 'caption' && e.who === 'Bay FM').length, 1);
  ({ events } = run(state, 600));
  assert.equal(events.filter((e) => e.who === 'Bay FM').length, 0);
});

test('a first honk makes the offer, a second honk within 8 s accepts it', () => {
  let state = offered();
  assert.equal(locked(state), false);
  ({ state } = run(state, TIMING.offer - 10));
  const r = stepRace(state, { horn: true });
  assert.equal(r.state.phase, 'grid');
  assert.ok(types(r.events).includes('accept'));
  assert.equal(locked(r.state), true);
  assert.equal(brakesHeld(r.state), true);
});

test('8 s with no second honk declines, says so, and waits 20 s before the next offer', () => {
  let state = offered();
  const r = run(state, TIMING.offer);
  state = r.state;
  assert.equal(state.phase, 'idle');
  assert.ok(r.events.some((e) => e.type === 'caption' && e.text === 'Thought so.'));
  assert.ok(types(r.events).includes('declined'));
  assert.equal(stepRace(state, { horn: true }).state.phase, 'idle');
  ({ state } = run(state, TIMING.cooldown));
  assert.equal(stepRace(state, { horn: true }).state.phase, 'offered');
});

test('no offer with a fare aboard or on foot; a fare honk gets the fare line instead', () => {
  let { state } = run(createRaceState(), TIMING.narrateAfter + 3, { driving: true });
  let r = stepRace(state, { horn: true, blocked: 'fare' });
  assert.equal(r.state.phase, 'idle');
  assert.ok(r.events.some((e) => /Drop your customer first/.test(e.text)));
  r = stepRace(r.state, { horn: true, blocked: 'foot' });
  assert.equal(r.state.phase, 'idle');
  assert.equal(r.events.length, 0);
  // An offer on the card is withdrawn when the player gets out or takes a fare.
  state = offered();
  r = stepRace(state, { blocked: 'foot' });
  assert.equal(r.state.phase, 'idle');
  assert.equal(requestRace(r.state, 'fare').state.phase, 'idle');
});

test('no offer comes by itself: nobody honked, and the road stays free (few words on the road, 2026-12-25)', () => {
  const { state } = run(createRaceState(), TIMING.narrateAfter + 2, { driving: true });
  const r = run(state, TIMING.notice * 3);
  assert.equal(r.events.filter((e) => e.type === 'offer').length, 0);
  assert.equal(r.state.phase, 'idle');
});

test('three honks one second apart, the third long, then Go; the brakes hold until Go', () => {
  let state = raceStarted();
  const honks = [];
  let go = -1;
  for (let i = 0; i < GO_TICK + 5; i++) {
    const r = stepRace(state, {});
    state = r.state;
    for (const e of r.events) {
      if (e.type === 'honk') honks.push({ n: e.n, at: i, seconds: e.seconds });
      if (e.type === 'go') go = i;
    }
    if (go < 0) assert.equal(brakesHeld(state), true);
  }
  assert.deepEqual(honks.map((h) => h.n), [1, 2, 3]);
  assert.deepEqual(honks.map((h) => h.at - honks[0].at), [0, HZ, 2 * HZ]);
  assert.deepEqual(honks.map((h) => h.seconds), [0.3, 0.3, 0.6]);
  assert.equal(go - honks[2].at, Math.round(0.6 * HZ));
  assert.equal(state.phase, 'racing');
  assert.equal(brakesHeld(state), false);
});

function toGo() {
  let state = raceStarted();
  ({ state } = run(state, GO_TICK));
  assert.equal(state.phase, 'racing');
  return state;
}

test('a lead change that holds two seconds plays one line; the finish settles plus or minus $1,000', () => {
  let state = toGo();
  let r = run(state, 4 * HZ, { player: 100, dax: 140 });
  assert.equal(r.state.leader, 'dax');
  r = run(r.state, 3 * HZ, { player: 200, dax: 150 });
  assert.equal(r.state.leader, 'player');
  assert.equal(r.events.filter((e) => e.type === 'lead').length, 1);
  assert.equal(r.events.filter((e) => e.type === 'caption' && e.who === 'Dax').length, 1);
  const win = stepRace(r.state, { player: 5980, dax: 5900, finished: 'player' });
  const f = win.events.find((e) => e.type === 'finish');
  assert.equal(f.winner, 'player');
  assert.equal(f.deltaCents, STAKE_CENTS);
  assert.equal(win.state.phase, 'banner');
  assert.equal(locked(win.state), true);
  const lose = stepRace(r.state, { finished: 'dax' });
  assert.equal(lose.events.find((e) => e.type === 'finish').deltaCents, -STAKE_CENTS);
  assert.ok(lose.events.some((e) => e.type === 'caption' && /thousand down/.test(e.text)));
});

test('the banner lasts 3 s, the result card takes a rematch honk, or ends by itself after TIMING.result', () => {
  let state = stepRace(toGo(), { finished: 'dax' }).state;
  let r = run(state, TIMING.banner);
  assert.equal(r.state.phase, 'result');
  assert.equal(locked(r.state), false);
  const again = stepRace(r.state, { horn: true });
  assert.equal(again.state.phase, 'grid');
  assert.equal(again.state.raceId, 2);
  assert.ok(again.events.some((e) => e.type === 'accept' && e.rematch));
  r = run(r.state, TIMING.result);
  assert.equal(r.state.phase, 'idle');
  assert.ok(types(r.events).includes('end'));
});

test('while the choice after the race counts down (keep), the card stays however long; then it ends as before (issue 833)', () => {
  const card = run(stepRace(toGo(), { finished: 'dax' }).state, TIMING.banner).state;
  let r = run(card, TIMING.result * 6, { keep: true }); // (a rider stops a minute for a drink)
  assert.equal(r.state.phase, 'result');
  assert.ok(!types(r.events).includes('end'));
  assert.equal(stepRace(r.state, { horn: true }).state.phase, 'grid');
  r = run(r.state, 2);
  assert.equal(r.state.phase, 'idle');
  assert.ok(types(r.events).includes('end'));
});

test('the menu offers a way out of a race, and never a price for it', () => {
  assert.equal(leaveLabel(), 'Leave race');
});

test('stopping a race: before Go nothing is paid; after Go it is not won, and free as well', () => {
  const before = stopRace(raceStarted());
  assert.equal(before.state.phase, 'idle');
  assert.ok(!types(before.events).includes('finish'));
  assert.ok(types(before.events).includes('end'));
  const after = stopRace(toGo());
  const f = after.events.find((e) => e.type === 'finish');
  assert.equal(f.how, 'forfeit');
  assert.equal(f.deltaCents, 0);
  assert.ok(!after.events.some((e) => e.type === 'line' && /thousand/.test(e.text)), 'nobody asks for money');
});
test('a race that is left is over at once: no banner, no card, no rematch by a honk; the others drive on for a while', () => {
  let r = stopRace(toGo());
  assert.ok(wasLeft(r.state)); assert.equal(locked(r.state), false, 'the player is free');
  assert.deepEqual(types(r.events).filter((t) => t === 'finish' || t === 'result' || t === 'end'), ['finish', 'result']);
  for (let i = 0; i < TIMING.left - 1; i++) { r = stepRace(r.state, { horn: i === 60 }); assert.ok(wasLeft(r.state), 'tick ' + i); }
  r = stepRace(r.state, {});
  assert.equal(r.state.phase, 'idle'); assert.ok(types(r.events).includes('end'));
  assert.equal(wasLeft(run(toGo(), 60 * 60, { player: 10, dax: 9999 }).state), false);
});

test('the menu offer works anywhere a race may start', () => {
  const r = requestRace(createRaceState());
  assert.equal(r.state.phase, 'offered');
  assert.ok(r.events.some((e) => e.type === 'offer' && e.by === 'menu'));
});

test('a race nobody finishes in 12 minutes ends as a loss on time, once', () => {
  const start = toGo();
  let r = run(start, TIMING.limit - 2, { player: 10, dax: 5 });
  assert.equal(r.state.phase, 'racing');
  assert.ok(!types(r.events).includes('finish'));
  r = run(r.state, 3, { player: 10, dax: 5 });
  const f = r.events.filter((e) => e.type === 'finish');
  assert.equal(f.length, 1);
  assert.deepEqual([f[0].winner, f[0].how, f[0].deltaCents], ['dax', 'time', -STAKE_CENTS]);
  assert.equal(r.state.phase, 'banner');
  assert.equal(f[0].seconds, TIMING.limit / HZ);
});

test('the tally: each finish counts one race and one win or loss, and the finish reports the race time', () => {
  let state = toGo();
  ({ state } = run(state, 90 * HZ - 1 - (state.tick - state.startTick), { player: 100, dax: 50 }));
  let r = stepRace(state, { player: 6000, dax: 5000, finished: 'player' });
  assert.equal(r.events.find((e) => e.type === 'finish').seconds, 90);
  assert.deepEqual([r.state.races, r.state.wins, r.state.losses], [1, 1, 0]);
  // (a finish reported again on the banner books nothing more)
  const again = stepRace(r.state, { finished: 'player' });
  assert.ok(!types(again.events).includes('finish'));
  assert.equal(again.state.races, 1);
  // the rematch, lost: a new race id, its own finish
  ({ state } = run(r.state, TIMING.banner));
  state = stepRace(state, { horn: true }).state;
  ({ state } = run(state, 2 * TIMING.fade + 1));
  ({ state } = run(state, GO_TICK));
  assert.equal(state.phase, 'racing');
  r = stepRace(state, { finished: 'dax' });
  const f = r.events.find((e) => e.type === 'finish');
  assert.deepEqual([f.raceId, f.winner, f.deltaCents], [2, 'dax', -STAKE_CENTS]);
  assert.deepEqual([r.state.races, r.state.wins, r.state.losses], [2, 1, 1]);
});

test('money moves once per race: closing the banner or the card pays nothing, and no race starts inside a race', () => {
  const done = stepRace(toGo(), { finished: 'player' }).state;
  for (const s of [done, run(done, TIMING.banner).state]) {
    const stop = stopRace(s);
    assert.deepEqual(types(stop.events), ['end']);
    assert.equal(stop.state.phase, 'idle');
    assert.equal(stop.state.wins, 1);
  }
  // (the menu's offer and the Start button do nothing on the grid, in the countdown, in the race or on the banner)
  for (const s of [raceStarted(), toGo(), done]) {
    for (const r of [requestRace(s), startNow(s, null)]) { assert.equal(r.state, s); assert.deepEqual(r.events, []); }
  }
  // a rematch honk with a fare aboard starts nothing
  const card = run(done, TIMING.banner).state;
  assert.equal(stepRace(card, { horn: true, blocked: 'fare' }).state.phase, 'result');
});

test('Dax\'s race lines: at least 8 s apart, none twice in one race, one per lead change at most', () => {
  let state = toGo();
  const lines = [];
  let changes = 0;
  // the lead swaps every 3 s for 2 minutes
  for (let i = 0; i < 120 * HZ; i++) {
    const ahead = Math.floor(i / (3 * HZ)) % 2 === 0;
    const r = stepRace(state, { player: ahead ? 110 : 100, dax: ahead ? 100 : 110 });
    state = r.state;
    for (const e of r.events) {
      if (e.type === 'lead') changes++;
      if (e.type === 'caption') { assert.equal(e.who, 'Dax'); lines.push({ at: i, text: e.text }); }
    }
  }
  assert.equal(changes, 39, 'each swap that held 2 s is a lead change');
  assert.equal(state.leadChanges, changes);
  assert.ok(lines.length >= 8 && lines.length <= 10, String(lines.length));
  for (let i = 1; i < lines.length; i++) assert.ok(lines[i].at - lines[i - 1].at >= TIMING.lineGap, 'too soon: ' + lines[i].text);
  assert.equal(new Set(lines.map((l) => l.text)).size, lines.length, 'no line twice');
});

test('a staged start commits once and shows three immediately, then two, one and Go', () => {
  const idle = createRaceState();
  const first = startNow(idle, null, true);
  assert.deepEqual(types(first.events), ['accept', 'grid', 'honk']);
  assert.equal(first.state.phase, 'countdown');
  assert.equal(first.events.at(-1).n, 1);
  assert.equal(brakesHeld(first.state), true);
  assert.deepEqual(startNow(first.state, null, true).events, []);
  const race = run(first.state, GO_TICK - TIMING.countIn);
  assert.deepEqual(types(race.events), ['honk', 'honk', 'go']);
  assert.deepEqual(race.events.slice(0, 2).map(e => e.n), [2, 3]);
  assert.equal(race.state.phase, 'racing');
  assert.equal(brakesHeld(race.state), false);
  assert.equal(startNow(idle, 'fare', true).state.phase, 'idle');
  assert.equal(startNow(idle).state.phase, 'grid');
});

test('a staged start behind the loading picture sets the grid once and counts only when the picture is gone', () => {
  const first = startNow(createRaceState(), null, true, false, false);
  assert.deepEqual(types(first.events), ['accept', 'grid']);
  assert.equal(first.state.phase, 'grid');
  assert.equal(brakesHeld(first.state), true);
  assert.deepEqual(startNow(first.state, null, true).events, []);
  const behind = run(first.state, 20 * HZ, { gridReady: false });
  assert.equal(behind.state.phase, 'grid');
  assert.deepEqual(behind.events, [], 'the cars are not set out a second time, and nothing is counted or said');
  const shown = stepRace(behind.state, {});
  assert.equal(shown.state.phase, 'countdown');
  assert.deepEqual(shown.events, [], 'no line to read');
  assert.deepEqual(run(shown.state, TIMING.firstDigit - 1).events, [], 'the player sees the grid for a moment first');
  assert.equal(run(shown.state, TIMING.firstDigit).events[0].n, 1);
  const race = run(shown.state, GO_TICK - shown.state.t);
  assert.deepEqual(race.events.map((e) => [e.type, e.n]), [['honk', 1], ['honk', 2], ['honk', 3], ['go', undefined]]);
  assert.equal(race.state.phase, 'racing');
  assert.equal(brakesHeld(race.state), false);
});

test('the opening drive rewards the finish once, including behind Dax, and leaves other starts alone', () => {
  const start = startNow(createRaceState(), null, true, true);
  const driving = run(start.state, GO_TICK).state;
  assert.equal(driving.phase, 'racing');
  for (const finished of ['player', 'dax']) {
    const done = run(driving, 3, { finished });
    assert.equal(done.state.winner, finished);
    assert.equal(done.state.deltaCents, 100_000);
    assert.deepEqual(done.events.filter(e => e.type === 'finish').map(e => e.deltaCents), [100_000]);
    assert.equal(startNow(stopRace(done.state).state).state.openingRun, false);
  }
  assert.equal(stopRace(driving).state.deltaCents, 0);
  assert.equal(stepRace({ ...driving, tick: driving.startTick + TIMING.limit }).state.deltaCents, 0);
});

test('Dax does not wait for a honk while a fare or the street blocks a race (playthrough race-rules)', () => {
  let { state } = run(createRaceState(), 1, { driving: true });
  ({ state } = run(state, TIMING.narrateAfter + 2));
  assert.equal(noticeOpen(state), true);
  assert.equal(noticeOpen(state, 'fare'), false);
  assert.equal(noticeOpen(state, 'foot'), false);
  assert.equal(noticeOpen(state, null), true);
});

test('Dax names a thousand only when the race was run for it', async () => {
  const { lineAtTheEnd, LINES } = await import('./state.mjs');
  for (const text of [...LINES.heWins, ...LINES.youWin]) {
    assert.equal(lineAtTheEnd(text, true), text);
    assert.doesNotMatch(lineAtTheEnd(text, false) ?? '', /thousand|grand/i);
  }
});
