// The director's rules (director.mjs): when a surprise comes, which one, and above all when none does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RULES, createDirector, gate, leadFor } from './director.mjs';

const DT = 0.1, FREE = { driving: true, free: true, roam: true };
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const K = (id, size, family, along = false) => ({ id, size, family, along, weight: 1 });
/** As many kinds as the rules ask for: ten small ones and six big ones, a few of them come along with the player. */
const KINDS = [
  ...['smash', 'slide', 'smash', 'horn', 'gate', 'gate', 'horn', 'slide'].map((f, i) => K('s' + i, 'small', f)), K('a0', 'small', 'chase', true), K('a1', 'small', 'chase', true),
  ...['push', 'horn', 'chase', 'follow', 'slide'].map((f, i) => K('b' + i, 'big', f)), K('a2', 'big', 'tow', true),
];
const place = (kind, lead) => ({ x: 0, z: -lead, d: lead });
/** `seconds` of driving; `extra`: what is different at t; `each(d, t, cue)` after every step. Returns the cues. */
function run(d, seconds, extra = {}, each = () => {}) {
  const cues = [];
  for (let i = 0; i < seconds / DT; i++) {
    const t = i * DT, cue = d.step({ dt: DT, x: 0, z: 0, speed: 14, place, state: FREE, ...(typeof extra === 'function' ? extra(t) : extra) });
    if (cue) cues.push({ t, ...cue });
    each(d, t, cue);
  }
  return cues;
}
const make = (seed = 5, more = {}) => createDirector({ kinds: KINDS, rand: rng(seed), ...more });
const on = (t) => ({ x: 14 * t }); // (straight on through the city)
const over = (how) => (d, t, cue) => { if (cue?.type === 'begin') d.over(how); };
const bigs = (l) => l.filter((c) => c.kind.size === 'big').length;

test('nothing starts in a race, with a rider aboard, in the ten-minute loop, in a menu, on foot or on autopilot', () => {
  const states = {
    race: { ...FREE, free: false, roam: false, racing: true, hold: true }, 'a race that only says so': { ...FREE, racing: true }, challenge: { ...FREE, run: {} }, 'ten-minute loop': { driving: true, quiet: true, hold: true },
    'rider aboard': { ...FREE, fare: 'drop' }, 'a daily shift': { ...FREE, free: false, roam: false, loose: false, shift: true }, menu: { ...FREE, menu: true }, intro: { ...FREE, intro: true }, 'on foot': { ...FREE, onFoot: true }, autopilot: { driving: true }, 'not driving': { ...FREE, driving: false }, 'no state': null,
  };
  for (const [name, state] of Object.entries(states)) {
    assert.equal(gate(state), 'stop', name);
    assert.deepEqual(run(make(), 600, (t) => ({ ...on(t), state })), [], name);
  }
  assert.equal(gate(FREE), 'all');
});

test('on the way to a booked rider, and between two fares of a shift, small things still happen', () => {
  // (loops/state.mjs: a booked rider starts a shift by itself, so `free` and `roam` are off there. Before 2026-12-25 that stopped every event of a drive.)
  const state = { ...FREE, free: false, roam: false, loose: true, shift: true, fare: 'pickup' };
  assert.equal(gate(state), 'small');
  assert.equal(gate({ ...state, fare: null }), 'small');
  const l = run(make(), 600, (t) => ({ ...on(t), state }), over('joined'));
  assert.ok(l.length >= 12, l.length + ' in ten minutes');
  assert.equal(bigs(l), 0);
});

test('a player who takes part gets one surprise after another, a big one now and then; the first soon', () => {
  const l = run(make(), 600, on, over('joined'));
  assert.ok(l[0].t <= RULES.firstS + RULES.retryS, 'the first after ' + l[0].t);
  for (let i = 1; i < l.length; i++) {
    const gap = l[i].t - l[i - 1].t, [least, most] = l[i - 1].kind.size === 'big' ? RULES.bigGap : RULES.smallGap;
    assert.ok(gap >= least - DT && gap <= most + RULES.relaxS + RULES.retryS, `${gap.toFixed(1)} s after a ${l[i - 1].kind.size} one`);
  }
  assert.ok(bigs(l) >= 3, bigs(l) + ' big ones');
  for (let i = 0, small = RULES.smallsPerBig - 1; i < l.length; i++) { if (l[i].kind.size === 'big') { assert.ok(small >= RULES.smallsPerBig); small = 0; } else small++; }
});

test('never the same kind twice running, and one of the last few only when nothing else is left', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const l = run(make(seed), 900, on, over('joined'));
    l.forEach((c, i) => assert.ok(!i || c.kind.id !== l[i - 1].kind.id, 'twice ' + c.kind.id));
    const soon = l.filter((c, i) => l.slice(Math.max(0, i - RULES.lastKinds), i).some((p) => p.kind.id === c.kind.id)).length;
    assert.ok(soon <= l.length * 0.1, soon + ' of ' + l.length + ' came again soon');
  }
  // (with one single kind there is nothing to choose: it comes once)
  assert.equal(run(createDirector({ kinds: [KINDS[0]], rand: rng(1) }), 900, on, over('joined')).length, 1);
});

test('one at a time: while one is on nothing else begins, however long it takes', () => {
  assert.equal(run(make(), 600, on).length, 1);
});

test('a player who ignores them all gets fewer, further apart from the third on, and hardly a big one', () => {
  const joined = run(make(), 600, on, over('joined')), passed = run(make(), 600, on, over('passed'));
  assert.ok(passed.length < joined.length, `${passed.length} against ${joined.length}`);
  assert.ok(bigs(passed) <= 1, bigs(passed) + ' big ones');
  for (let i = RULES.misses; i < passed.length; i++) assert.ok(passed[i].t - passed[i - 1].t >= RULES.smallGap[0] * RULES.easeGap - DT, 'after ' + (passed[i].t - passed[i - 1].t));
});

test('on the way to a rider: small ones only', () => {
  const l = run(make(), 600, (t) => ({ ...on(t), state: { driving: true, roam: true, fare: 'pickup' } }), over('joined'));
  assert.ok(l.length > 3 && bigs(l) === 0);
});

test('standing still: one visitor, then nothing; moving off: one comes soon', () => {
  assert.deepEqual(run(make(), 600, { speed: 0 }).map((c) => c.type), ['visitor']);
  const d = make();
  run(d, 20, on, over('joined')); run(d, 40, { speed: 0 });
  const next = run(d, 30, on, over('joined'))[0];
  assert.ok(next.t <= RULES.movingOffS + RULES.retryS, 'after ' + next.t);
});

test('a race takes a live one away, and there is peace after it', () => {
  const d = make();
  run(d, 10, on);
  assert.ok(d.info().live);
  assert.deepEqual(run(d, 5, { state: { driving: true, racing: true } }).map((c) => c.type), ['clear']);
  assert.equal(d.info().live, null);
  assert.deepEqual(run(d, RULES.afterOtherS - 1, on), []);
  assert.equal(run(d, 5, on, over('joined')).length, 1);
});

test('driving in circles is noticed, a long way there and back is not', () => {
  const round = make(), away = make();
  run(round, 120, (t) => ({ x: 60 * Math.sin(t / 4), z: 60 * Math.cos(t / 4) }), over('joined'));
  run(away, 120, on, over('joined'));
  assert.ok(round.info().circling);
  assert.ok(!away.info().circling);
});

test('turned off: before it was in sight it never was, after that the next one comes soon', () => {
  const d = make();
  const first = run(d, 10, on)[0];
  d.over('lost');
  assert.ok(!(first.kind.id in d.save()), 'not met');
  assert.ok(Math.abs(d.info().due - RULES.retryS) < 1e-9);
  const second = run(d, 5, on)[0];
  d.over('left');
  assert.ok(second.kind.id in d.save());
  assert.ok(Math.abs(d.info().due - RULES.leftS) < 1e-9);
});

test('no second one at the same corner for five minutes', () => {
  const d = make(), seen = [], here = (kind, lead, free) => { const at = { x: 0, z: -lead }; seen.push(free(at)); return free(at) ? at : null; };
  run(d, 10, { place: here }); d.over('joined');
  run(d, 60, { place: here }, over('joined'));
  assert.ok(seen[0] && seen.slice(1).every((free) => !free));
});

test('no spot: it looks again, and before long takes one that needs none', () => {
  const l = run(make(), 60, (t) => ({ ...on(t), place: () => null }), over('joined'));
  assert.ok(l.length >= 1 && l.every((c) => c.at === null && c.kind.along), 'they come along');
  assert.ok(l[0].t <= RULES.firstS + RULES.relaxS + 2 * RULES.retryS, 'after ' + l[0].t);
});

test('what the player has met and likes is kept for the next session, and a broken record does no harm', () => {
  const d = make();
  run(d, 300, on, over('joined'));
  const record = JSON.parse(JSON.stringify(d.save()));
  assert.ok(Object.keys(record).length > 5);
  for (const h of Object.values(record)) assert.ok(h.at === null && h.taste > 1 && h.taste <= RULES.taste.most);
  assert.ok(run(make(5, { record }), 60, on, over('joined')).length > 0);
  for (const bad of [{ s0: null }, { s0: 7 }, { s0: {} }, { s0: { at: null, taste: null } }, { s0: { at: 'x', taste: 'much' } }, { s0: { at: null, taste: -4 } }]) {
    const only = createDirector({ kinds: [KINDS[0]], rand: rng(2), record: bad }), l = run(only, 60, on, over('joined'));
    assert.equal(l.length, 1, 'it still comes: ' + JSON.stringify(bad));
    assert.ok(Number.isFinite(only.save().s0.taste), JSON.stringify(bad));
  }
});

test('the faster the player, the further ahead; in fog nothing begins further off than it can be seen', () => {
  assert.equal(leadFor(0), RULES.leadMin);
  assert.equal(leadFor(20), 20 * RULES.leadS);
  assert.equal(leadFor(200), RULES.leadMax);
  assert.equal(leadFor(45, true), RULES.fogMax);
});
