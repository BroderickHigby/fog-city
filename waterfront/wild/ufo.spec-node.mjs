import test from 'node:test';
import assert from 'node:assert/strict';
import { createUfo, UFO, PAY } from './ufo-brain.mjs';

const DT = 1 / 60;
function drive({ seconds, start = {}, act = () => {}, free = true }) {
  const it = createUfo(), all = [], p = { car: true, free, up: false, speed: 0, heading: 0, x: UFO.x, z: UFO.z + 120, ...start };
  for (let t = 0; t < seconds; t += DT) {
    act(p, t, it.state);
    p.x += Math.sin(p.heading) * p.speed * DT; p.z -= Math.cos(p.heading) * p.speed * DT;
    for (const e of it.step(DT, p)) all.push({ ...e, t });
    assert.ok([it.state.x, it.state.z, it.state.high].every(Number.isFinite));
  }
  return { it, all, kinds: all.map((e) => e.type).filter((k) => k !== 'kick') };
}
test('it only hangs there while nobody may be played with, or is on foot', () => {
  assert.deepEqual(drive({ seconds: 60, free: false }).kinds, []);
  assert.deepEqual(drive({ seconds: 60, start: { car: false } }).kinds, []);
});
test('a car that stands is taken for a ride each round, then it leaves', () => {
  const { all, kinds } = drive({ seconds: 60 });
  assert.equal(kinds[0], 'hunt');
  assert.equal(kinds.filter((k) => k === 'caught').length, UFO.rounds);
  assert.equal(kinds.filter((k) => k === 'flung').length, UFO.rounds);
  assert.equal(all.find((e) => e.type === 'leave').dollars, UFO.rounds * PAY.ride);
});
test('the beam lifts the car for as long as it said, then flings it the way it looks', () => {
  const { all } = drive({ seconds: 20, start: { heading: Math.PI / 2 } });
  const c = all.find((e) => e.type === 'caught').t, f = all.find((e) => e.type === 'flung').t, last = all.filter((e) => e.type === 'kick' && e.t <= f).at(-1);
  assert.ok(Math.abs(f - c - UFO.lift) < 0.1);
  assert.ok(last.x > 20 && Math.abs(last.z) < 1);
});
test('a car that keeps moving and turning gets away, and that pays', () => {
  const { all, kinds } = drive({ seconds: 40, start: { speed: 24 }, act: (p, t) => { p.heading = Math.floor(t / 4) * (Math.PI / 2); } });
  assert.ok(kinds.includes('escaped'), kinds.join());
  assert.equal(all.find((e) => e.type === 'escaped').dollars, PAY.escape);
});
test('after it left it is gone for a while and comes back', () => {
  const { all } = drive({ seconds: 120 }), leave = all.find((e) => e.type === 'leave').t, back = all.find((e) => e.type === 'back').t;
  assert.ok(back - leave >= UFO.rest);
});
