import assert from 'node:assert/strict';
import test from 'node:test';
import { createRaceState, stepRace, requestRace, stopRace, locked, brakesHeld, noticeOpen, TIMING, GO_TICK, STAKE_CENTS, HZ } from './state.mjs';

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

test('Dax offers himself once if nobody honks in the 45 s notice', () => {
  let { state } = run(createRaceState(), TIMING.narrateAfter + 2, { driving: true });
  const r = run(state, TIMING.notice + 2);
  assert.equal(r.events.filter((e) => e.type === 'offer' && e.by === 'dax').length, 1);
  assert.equal(r.state.phase, 'offered');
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

test('the banner lasts 3 s, the result card takes a rematch honk, or ends after 20 s', () => {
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

test('stopping a race: before Go nothing is paid; after Go it is a forfeit and a loss', () => {
  const before = stopRace(raceStarted());
  assert.equal(before.state.phase, 'idle');
  assert.ok(!types(before.events).includes('finish'));
  assert.ok(types(before.events).includes('end'));
  const after = stopRace(toGo());
  const f = after.events.find((e) => e.type === 'finish');
  assert.equal(f.how, 'forfeit');
  assert.equal(f.deltaCents, -STAKE_CENTS);
});

test('the menu offer works anywhere a race may start', () => {
  const r = requestRace(createRaceState());
  assert.equal(r.state.phase, 'offered');
  assert.ok(r.events.some((e) => e.type === 'offer' && e.by === 'menu'));
});
