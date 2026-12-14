// node --test waterfront/flow/flow.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { FLOW, createFlow, stepFlow } from './flow.mjs';
import { CHAIN } from './chain.mjs';
import { MOVE } from './moves.mjs';

const car0 = (o = {}) => ({ x: 0, z: 0, heading: 0, speed: 14, lateral: 0, grounded: true, airTicks: 0, landingSpeed: 0, sinceContact: 600, hits: 0, impactSpeed: 0, personBumps: 0, ...o });

/** `frames` frames of `ticks` each; `at(t, car)` changes the car first. Returns the happenings as plain copies. */
function play(flow, car, frames, { ticks = 2, roam = true, paused = false, at = () => {} } = {}) {
  const out = [];
  for (let f = 0; f < frames; f++) {
    at(f * ticks, car);
    for (const h of stepFlow(flow, car, [], 0, ticks, roam, paused)) out.push({ ...h, result: h.result && { ...h.result } });
  }
  return out;
}
/** A drift of `ticks` ticks (the slide held, then let go). */
const drift = (ticks) => (t, c) => { c.lateral = t < ticks ? 3.4 : 0; };
const kinds = (hs) => hs.map((h) => h.kind + (h.why ? ':' + h.why : ''));

test('a move starts a chain; when the clock runs out it is banked with the flow event fields', () => {
  const flow = createFlow(), car = car0();
  play(flow, car, 1);
  const moved = play(flow, car, 30, { at: drift(40) });
  assert.deepEqual(kinds(moved), ['move']);
  assert.equal(moved[0].label, 'Drift');
  assert.equal(moved[0].started, true);
  assert.equal(flow.chain.live, true);
  const rest = play(flow, car, CHAIN.window[1] / 2 + 5);
  assert.deepEqual(kinds(rest), ['bank:clock']);
  assert.deepEqual(rest[0].result, { points: 100, cents: 100, moves: 1, chain: 1, top: 'Drift', counts: { drift: 1 } });
  assert.equal(flow.chain.live, false);
});

test('pulling over banks the chain at once', () => {
  const flow = createFlow(), car = car0();
  play(flow, car, 1);
  play(flow, car, 30, { at: drift(40) });
  const stop = play(flow, car, 40, { at: (t, c) => { c.speed = Math.max(0, 14 - t); } });
  assert.deepEqual(kinds(stop), ['bank:stop']);
});

test('a hard hit loses the chain; a light scrape does not', () => {
  const lost = createFlow(), car = car0();
  play(lost, car, 1);
  play(lost, car, 30, { at: drift(40) });
  car.hits = 1; car.impactSpeed = MOVE.crash + 1; car.sinceContact = 0;
  const crash = play(lost, car, 1);
  assert.deepEqual(kinds(crash), ['bust:crash']);
  assert.equal(crash[0].points, 100);
  assert.equal(lost.chain.live, false);

  const kept = createFlow(), c2 = car0();
  play(kept, c2, 1);
  play(kept, c2, 30, { at: drift(40) });
  c2.hits = 1; c2.impactSpeed = MOVE.crash - 1; c2.sinceContact = 0;
  assert.deepEqual(kinds(play(kept, c2, 1)), []);
  assert.equal(kept.chain.live, true);
});

test('a person touched: the chain is lost and flow is off for a while, then it counts again', () => {
  const flow = createFlow(), car = car0();
  play(flow, car, 1);
  play(flow, car, 30, { at: drift(40) });
  car.personBumps = 1; car.sinceContact = 0;
  const bump = play(flow, car, 1);
  assert.deepEqual(kinds(bump), ['bust:bump', 'off']);
  car.sinceContact = 600;
  // no move counts while flow is off
  const off = play(flow, car, 60, { at: drift(40) });
  assert.deepEqual(kinds(off), []);
  assert.ok(flow.off > 0);
  play(flow, car, FLOW.off / 2);
  assert.equal(flow.off, 0);
  const again = play(flow, car, 30, { at: drift(40) });
  assert.deepEqual(kinds(again), ['move']);
  // with no chain alive a bump still switches flow off
  const quiet = createFlow(), c2 = car0();
  play(quiet, c2, 1);
  c2.personBumps = 1; c2.sinceContact = 0;
  assert.deepEqual(kinds(play(quiet, c2, 1)), ['off']);
});

test('free roam ending banks the chain; when it begins again nothing from before counts', () => {
  const flow = createFlow(), car = car0();
  play(flow, car, 1);
  play(flow, car, 30, { at: drift(40) });
  assert.deepEqual(kinds(play(flow, car, 1, { roam: false })), ['bank:roam']);
  // a slide begun outside free roam is not a drift when free roam begins mid-slide
  car.lateral = 3.4;
  play(flow, car, 20, { roam: false });
  assert.deepEqual(kinds(play(flow, car, 10, { at: (t, c) => { c.lateral = 3.4; } })), []);
});

test('a pause holds everything; a trip taken from the menu banks the chain, a reset on the road loses it', () => {
  const flow = createFlow(), car = car0();
  play(flow, car, 1);
  play(flow, car, 30, { at: drift(40) });
  const left = flow.chain.left;
  assert.deepEqual(kinds(play(flow, car, 200, { paused: true })), []);
  assert.equal(flow.chain.left, left);
  car.x += 900;
  assert.deepEqual(kinds(play(flow, car, 1)), ['bank:travel']);

  const reset = createFlow(), c2 = car0();
  play(reset, c2, 1);
  play(reset, c2, 30, { at: drift(40) });
  c2.x += 900;
  assert.deepEqual(kinds(play(reset, c2, 1)), ['bust:reset']);
});

test('the clock stands while a move is in progress (in the air)', () => {
  const flow = createFlow(), car = car0({ speed: 20 });
  play(flow, car, 1);
  play(flow, car, 30, { at: drift(40) });
  const left = flow.chain.left;
  play(flow, car, 6, { at: (t, c) => { c.grounded = false; c.airTicks = t + 2; } });
  assert.equal(flow.chain.left, left);
});

test('the same happenings array comes back every frame', () => {
  const flow = createFlow(), car = car0();
  const a = stepFlow(flow, car, [], 0, 2, true, false);
  const b = stepFlow(flow, car, [], 0, 2, true, false);
  assert.equal(a, b);
});

test('a move in progress that leaves the street tells the view once; the chain lives on', () => {
  const flow = createFlow(), car = car0();
  stepFlow(flow, car, [], 0, 2, true, false, true);
  const out = [];
  for (let t = 0; t < 120; t += 2) {
    car.lateral = 3.4;
    for (const h of stepFlow(flow, car, [], 0, 2, true, false, t < 40)) out.push(h.kind);
  }
  assert.deepEqual(out, ['move', 'street']);
  assert.equal(flow.chain.live, true);
});
