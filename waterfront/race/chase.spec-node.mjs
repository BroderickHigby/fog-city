// LC_ALL=C node --test waterfront/race/chase.spec-node.mjs
// Race Dax M6, the Presidio chase: the catch rule, the time limit, the payoff and the way out.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CHASE, createChase, stepChase, chaseCents, chaseText } from './chase.mjs';
import { createVoice, request, heard, newRace, VOICE } from './voice.mjs';
import { DAX_LINES, allLines } from './dax-lines.mjs';

const dt = 1 / 60;
/** Run a chase with `move(t)` giving { hunterS, runnerS, dist } each tick; returns the chase and its events. */
function run(c, move, seconds = 200, letGoAt = Infinity) {
  const events = [];
  for (let t = 0; t < seconds && c.phase !== 'over'; t += dt) {
    const m = c.phase === 'on' ? move(c.t) : { hunterS: 0, runnerS: CHASE.startGap, dist: CHASE.startGap };
    const r = stepChase(c, { ...m, dt, letGo: c.phase === 'on' && c.t >= letGoAt });
    c = r.chase;
    events.push(...r.events.map((e) => ({ ...e, at: +t.toFixed(2) })));
  }
  return { c, events, types: events.map((e) => e.type) };
}
const won = createChase({ won: true, startS: 6057, endS: 9200 });
const lost = createChase({ won: false, startS: 6057, endS: 9200 });

test('roles: a race win makes the player the hunter, a loss the runner', () => {
  assert.equal(won.role, 'hunt'); assert.equal(won.runner, 'dax');
  assert.equal(lost.role, 'run'); assert.equal(lost.hunter, 'dax');
});

test('staged start: nothing counts until the honk ends', () => {
  const r = run(won, () => ({ hunterS: 0, runnerS: 0, dist: 0 }), CHASE.stagedS - .1);
  assert.equal(r.c.phase, 'staged');
  assert.equal(r.c.meter, 0);
});

test('catch rule: within 10 m the meter fills in 1.5 s; the catch pays $200 to the hunting player', () => {
  const r = run(won, (t) => ({ hunterS: 1000 + 30 * t, runnerS: 1006 + 30 * t, dist: 6 }));
  const caught = r.events.find((e) => e.type === 'caught');
  assert.ok(caught, r.types.join());
  assert.equal(caught.how, 'meter');
  assert.equal(caught.cents, CHASE.bonusCents);
  // (1.5 s after the staged start, within a tick)
  assert.ok(Math.abs(caught.at - CHASE.stagedS - CHASE.fillS) < .05, 'caught at ' + caught.at);
  assert.ok(r.types.includes('close'));
  assert.equal(r.types.at(-1), 'over');
});

test('catch rule: the meter empties outside 10 m, so brushing past for a second is not a catch', () => {
  const r = run(won, (t) => {
    const close = (t % 4) < 1; // 1 s close in every 4 s
    return { hunterS: 30 * t, runnerS: 30 * t + (close ? 6 : 40), dist: close ? 6 : 40 };
  }, CHASE.stagedS + 30);
  assert.ok(!r.types.includes('caught'), r.types.join());
  assert.ok(r.c.meter < .8);
});

test('catch rule: a pass by 3 m fills the meter at once', () => {
  const r = run(won, (t) => ({ hunterS: 500 + 40 * t, runnerS: 520 + 30 * t, dist: Math.abs(20 - 10 * t) + 3, hunterD: 0, runnerD: 2 }));
  const caught = r.events.find((e) => e.type === 'caught');
  assert.equal(caught.how, 'pass');
});

test('the runner escapes at the Fort Point gate; the hunting player gets nothing more', () => {
  const r = run(won, (t) => ({ hunterS: 6057 + 30 * t, runnerS: 6057 + 80 + 32 * t, dist: 80 + 2 * t }));
  const e = r.events.find((x) => x.type === 'escaped');
  assert.equal(e.how, 'gate');
  assert.equal(e.cents, 0);
  assert.ok(r.types.includes('halfway'));
});

test('time limit: the runner escapes when the clock runs out; running, the player then cancels the $1,000 loss', () => {
  const r = run(lost, (t) => ({ hunterS: 10 * t, runnerS: 10 * t + 40, dist: 40 }), 200);
  const e = r.events.find((x) => x.type === 'escaped');
  assert.equal(e.how, 'time');
  assert.ok(Math.abs(e.at - CHASE.stagedS - CHASE.limitS) < .05, 'at ' + e.at);
  assert.equal(e.cents, CHASE.refundCents);
});

test('a gap of 320 m held 3 s is an escape', () => {
  const r = run(lost, (t) => ({ hunterS: 20 * t, runnerS: 20 * t + 80 + 30 * t, dist: 80 + 30 * t }), 200);
  assert.equal(r.events.find((x) => x.type === 'escaped').how, 'gap');
});

test('Dax catching the running player keeps the loss: no money', () => {
  const r = run(lost, () => ({ hunterS: 100, runnerS: 104, dist: 4 }));
  const e = r.events.find((x) => x.type === 'caught');
  assert.equal(e.cents, 0);
});

test('the way out: "Let him go" ends a hunt as an escape, "Pull over" a run as a catch', () => {
  const a = run(won, () => ({ hunterS: 0, runnerS: 60, dist: 60 }), 60, 5);
  assert.equal(a.events.find((e) => e.type === 'escaped').how, 'let-go');
  const b = run(lost, () => ({ hunterS: 0, runnerS: 60, dist: 60 }), 60, 5);
  assert.equal(b.events.find((e) => e.type === 'caught').how, 'let-go');
  assert.equal(chaseCents('run', 'caught'), 0);
});

test('the HUD line says the role, the gap and the time left', () => {
  assert.match(chaseText({ ...won, phase: 'on', t: 10, gapM: 42 }), /^Catch Dax · 150 ft ahead · 1:35$/);
  assert.match(chaseText({ ...lost, phase: 'on', t: 0, gapM: 80 }), /^Lose Dax · 250 ft back · 1:45$/);
});

test('voice: at least 6 s between lines, cooldowns, no line twice in a race, a result may cut in', () => {
  let v = createVoice(7);
  let r = request(v, 'youCrash', 0); v = r.voice;
  assert.ok(r.line);
  assert.equal(request(v, 'youBoost', 60).line, null, 'within the gap');
  r = request(v, 'youCrash', 7 * 60); assert.equal(r.line, null, 'trigger cooldown 10 s');
  r = request(v, 'youBoost', 7 * 60); assert.ok(r.line); v = r.voice;
  r = request(v, 'caughtHunt', 7 * 60 + 90); assert.ok(r.line, 'priority 3 cuts in after 1.2 s'); v = r.voice;
  // a stale request is dropped
  assert.equal(request(v, 'youDrift', 100 * 60, 90 * 60).line, null);
  // no repeat in one race: every youCrash line once, then silence
  const seen = new Set();
  let tick = 1000 * 60;
  for (let i = 0; i < 20; i++) { tick += 11 * 60; const q = request(v, 'youCrash', tick); v = q.voice; if (q.line) { assert.ok(!seen.has(q.line.id)); seen.add(q.line.id); } }
  assert.equal(seen.size, DAX_LINES.youCrash.lines.length - 1, 'the first line was used before');
  v = newRace(v);
  tick += 11 * 60;
  assert.ok(request(v, 'youCrash', tick).line, 'a new race may use them again');
  // another way's caption counts for the gap
  v = heard(v, tick + 60 * 20);
  assert.equal(request(v, 'youBoost', tick + 60 * 21).line, null);
  assert.ok(VOICE.gap >= 6);
});

test('voice: the same seed gives the same order; every line has an id and text', () => {
  const order = (seed) => { let v = createVoice(seed), out = []; for (let i = 0; i < 4; i++) { const r = request(v, 'heBoosts', i * 20 * 60); v = r.voice; out.push(r.line?.id); } return out.join(); };
  assert.equal(order(3), order(3));
  const ids = allLines().map((l) => l.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(allLines().every((l) => l.text.length > 8 && !/[—–]/.test(l.text)));
});

test('Dax speaks of what happened: no lamp post after a hit on a car, no taxi when the player drives his own car', async () => {
  const { lineFits, request, createVoice } = await import('./voice.mjs');
  assert.ok(lineFits('Bold line. The lamp post disagreed.'));
  assert.ok(!lineFits('Bold line. The lamp post disagreed.', { hit: 'car' }));
  assert.ok(!lineFits('Curb rash on a taxi. It\'s a look.', { cab: false }));
  for (let seed = 1; seed < 40; seed++) {
    const { line } = request(createVoice(seed), 'youCrash', 0, 0, { cab: false, hit: 'car' });
    assert.match(line.text, /on purpose/);
  }
});
