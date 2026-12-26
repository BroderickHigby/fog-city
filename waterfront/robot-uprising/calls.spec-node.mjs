import test from 'node:test';
import assert from 'node:assert/strict';
import { CALLS, beginCalls, createCalls, endCalls, readTime, stepCalls } from './calls.mjs';

const DT = 1 / 60;
const rng = (seed) => () => (seed = (seed * 16807 + 11) % 2147483647) / 2147483647;
/** Runs `seconds` with `at(t)`; gives what was said and when. */
function run(s, seconds, at, random = rng(3), long = () => null) {
  const said = [];
  for (let i = 0; i * DT < seconds; i++) { stepCalls(s, DT, at(i * DT), random, long); for (const e of s.events) if (e.type === 'say') said.push({ ...e, t: i * DT }); s.events.length = 0; }
  return said;
}

test('someone who does nothing hears that they come and to get out; each next step is said when it is due', () => {
  const s = createCalls(); beginCalls(s);
  assert.deepEqual(run(s, 12, () => ({ onFoot: false, gun: false, shot: false })).map((e) => e.id), ['coming', 'out'], 'no line about the gun while he sits in the car, and none twice');
  assert.deepEqual(run(s, 6, () => ({ onFoot: true, gun: false, shot: false })).map((e) => e.id), ['draw']);
  assert.deepEqual(run(s, 6, () => ({ onFoot: true, gun: true, shot: false })).map((e) => e.id), ['shoot']);
  assert.deepEqual(run(s, 9, () => ({ onFoot: true, gun: true, shot: true })), []);
});

test('a player who follows every line at once has heard all four within 14 s, one at a time', () => {
  const s = createCalls(), at = { onFoot: false, gun: false, shot: false }, lines = []; beginCalls(s);
  for (let i = 0; i < 14 / DT; i++) {
    stepCalls(s, DT, at, rng(9), () => null);
    for (const e of s.events) { if (e.type !== 'say') continue; lines.push({ from: i * DT, to: i * DT + e.seconds, id: e.id }); if (e.id === 'out') at.onFoot = true; if (e.id === 'draw') at.gun = true; if (e.id === 'shoot') at.shot = true; }
    s.events.length = 0;
  }
  assert.deepEqual(lines.map((l) => l.id), ['coming', 'out', 'draw', 'shoot']);
  for (let i = 1; i < lines.length; i++) assert.ok(lines[i].from >= lines[i - 1].to, `${lines[i].id} over ${lines[i - 1].id}`);
});

test('what he has done already is not said', () => {
  const s = createCalls(); beginCalls(s);
  assert.deepEqual(run(s, 12, () => ({ onFoot: true, gun: true, shot: true })).map((e) => e.id), ['coming']);
  const b = createCalls(); beginCalls(b);
  assert.deepEqual(run(b, 12, () => ({ onFoot: true, gun: true, shot: false })).map((e) => e.id), ['coming', 'shoot']);
  const c = createCalls(); beginCalls(c);
  assert.deepEqual(run(c, 12, () => ({ onFoot: false, gun: true, shot: true })).map((e) => e.id), ['coming'], 'he fights from the car: no order to leave it');
});

test('from the second time on only the first line, and never the one of last time', () => {
  const random = rng(5), s = createCalls(); let before = -1;
  for (let i = 0; i < 30; i++) {
    beginCalls(s, i > 0); const said = run(s, 7, () => ({ onFoot: false, gun: false, shot: false }), random);
    assert.equal(said[0].id, 'coming'); assert.notEqual(said[0].k, before); before = said[0].k;
    if (i) assert.equal(said.length, 1);
    endCalls(s);
  }
});

test('an attack that ends takes the line with it', () => {
  const s = createCalls(); beginCalls(s); run(s, 1, () => ({})); endCalls(s);
  assert.deepEqual(s.events, [{ type: 'quiet' }]); s.events.length = 0;
  assert.deepEqual(run(s, 5, () => ({})), []);
});

test('the orders are short', () => {
  for (const id of ['out', 'draw', 'shoot']) for (const t of CALLS[id]) assert.ok(t.split(' ').length <= 8, t);
  for (const t of CALLS.coming) assert.ok(readTime(t) < 5);
});

test('a gun drawn in the car is as good as getting out, and "shoot" waits until there is a robot to shoot at', () => {
  const s = createCalls(); beginCalls(s, false, 2);
  const said = run(s, 14, (t) => ({ onFoot: false, gun: true, shot: false, robots: t > 9 }));
  assert.deepEqual(said.map((e) => e.id), ['coming', 'shoot']); assert.ok(said[0].t >= 2 && said[1].t > 9);
});
