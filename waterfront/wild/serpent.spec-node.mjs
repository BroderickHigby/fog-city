import test from 'node:test';
import assert from 'node:assert/strict';
import { createSerpent, shoreX, SEA, PAY } from './serpent-brain.mjs';

const DT = 1 / 60;
function drive({ seconds, start = {}, act = () => {}, seed = 3, free = true, people }) {
  const it = createSerpent({ seed, z: 3500 }), all = [], p = { car: true, free, speed: 0, heading: Math.PI, x: -10250, z: 3500, ...start };
  for (let t = 0; t < seconds; t += DT) {
    act(p, t, it.state);
    p.x += Math.sin(p.heading) * p.speed * DT; p.z -= Math.cos(p.heading) * p.speed * DT;
    for (const e of it.step(DT, p, people)) all.push({ ...e, t });
    assert.ok([it.state.x, it.state.z, it.state.up].every(Number.isFinite));
    assert.ok(it.state.x < shoreX(it.state.z) + 40, 'it stays in the surf');
  }
  return { it, all, p, kinds: all.map((e) => e.type) };
}
test('it only swims while nobody may be played with', () => {
  assert.deepEqual(drive({ seconds: 60, free: false }).kinds, []);
});
test('it rises when a car comes along the beach, and warns before each ball of water', () => {
  const { all } = drive({ seconds: 30 });
  assert.equal(all[0].type, 'rise');
  assert.ok(all[0].t < 2);
  for (const s of all.filter((e) => e.type === 'spit')) assert.ok(all.some((e) => e.type === 'wind' && s.t - e.t > 0.9 && s.t - e.t < 1.3));
});
test('a car that stands is splashed at most three times, then it dives and rests', () => {
  const { all, kinds, it } = drive({ seconds: 60 });
  assert.equal(all.filter((e) => e.type === 'land' && e.hit).length, SEA.hits);
  assert.equal(all.filter((e) => e.type === 'kick').length, SEA.hits);
  assert.equal(kinds.filter((k) => k === 'dive').length, 1);
  assert.equal(it.state.mode, 'swim');
});
test('braking when it spits and speeding up again makes it miss, and that pays', () => {
  const { all } = drive({ seconds: 40, start: { z: 2900 }, act: (p, t, s) => { p.speed += Math.max(-14 * DT, Math.min(9 * DT, (s.balls.length ? 4 : 26) - p.speed)); } });
  const lands = all.filter((e) => e.type === 'land');
  assert.ok(lands.length >= 3 && lands.filter((e) => e.hit).length < lands.length / 2, JSON.stringify(lands.map((e) => e.hit)));
  assert.ok(all.some((e) => e.type === 'dodge'));
});
test('on the sand it strikes with its head; a miss leaves the head there to be rammed', () => {
  const z = 3500, x = shoreX(z) + 20;
  assert.ok(drive({ seconds: 20, start: { x, z } }).kinds.includes('bitten'));
  const { all } = drive({ seconds: 40, start: { x, z }, act: (p, t, s) => {
    const k = s.strike;
    if (!k) { p.speed = 0; return; }
    if (k.phase === 'coil' && k.t > SEA.strikeWind - 0.45) { p.heading = Math.PI; p.speed = 20; }
    if (k.phase === 'lies') { p.heading = Math.atan2(k.x - p.x, -(k.z - p.z)); p.speed = 14; }
  } });
  assert.ok(all.some((e) => e.type === 'rammed'), all.map((e) => e.type).join());
  assert.ok(all.find((e) => e.type === 'dive').dollars >= PAY.ram);
});
test('somebody on foot is looked at and nothing more', () => {
  const { kinds } = drive({ seconds: 100, start: { car: false } });
  for (const k of ['spit', 'kick', 'strike']) assert.ok(!kinds.includes(k), k);
});
test('no water goes where somebody stands', () => {
  assert.ok(!drive({ seconds: 60, people: () => true }).kinds.includes('spit'));
});
