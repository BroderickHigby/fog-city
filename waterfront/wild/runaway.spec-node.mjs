import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunaway, lineOf, RUN, PAY } from './runaway-brain.mjs';

const DT = 1 / 60, line = lineOf([[0, 0], [400, 0], [1100, 60]], 1.4);
function drive({ seconds, start = {}, act = () => {}, free = true, things = [] }) {
  const it = createRunaway(line), all = [], p = { car: true, free, up: false, speed: 0, heading: Math.PI / 2, x: 0, z: 9, ...start };
  for (let t = 0; t < seconds; t += DT) {
    act(p, t, it.state);
    p.x += Math.sin(p.heading) * p.speed * DT; p.z -= Math.cos(p.heading) * p.speed * DT;
    for (const e of it.step(DT, p, () => things)) all.push({ ...e, t });
    const at = line.at(it.state.s);
    for (const o of things) { const a = (o.x - at.x) * at.dx + (o.z - at.z) * at.dz, c = -(o.x - at.x) * at.dz + (o.z - at.z) * at.dx; if (Math.abs(a) < RUN.half && Math.abs(c) < RUN.wide) assert.ok(it.state.up > (o.person ? 1.9 : 1.6), 'over it, not through it: ' + it.state.up.toFixed(2)); }
  }
  return { it, all, p, kinds: all.map((e) => e.type) };
}
test('it stands at the top while nobody may be played with', () => {
  assert.deepEqual(drive({ seconds: 30, free: false }).kinds, []);
});
test('it rolls off when somebody drives there, and stops by itself at the foot of the street', () => {
  const { all, it } = drive({ seconds: 140 });
  assert.equal(all[0].type, 'off');
  assert.equal(all.at(-1).type, 'over');
  assert.equal(it.state.v, 0);
  assert.equal(all.at(-1).dollars, 0);
});
test('staying beside it for a few seconds pulls the brake, and pays', () => {
  const { all } = drive({ seconds: 60, act: (p, t, s) => { p.speed = s.v + Math.max(-6, Math.min(6, line.at(s.s).x - p.x)); p.z = line.at(s.s).z + 4; } });
  const e = all.find((k) => k.type === 'caught');
  assert.ok(e && e.t < 20, all.map((k) => k.type).join());
  assert.equal(e.dollars, PAY.caught);
});
test('it jumps over people and cars in its way, as long as they are', () => {
  const { all } = drive({ seconds: 90, things: [{ x: 620, z: 20, r: 1 }, { x: 150, z: 1.4, r: 0.4, person: true }, { x: 260, z: 1.4, r: 1 }, { x: 262.5, z: 1.4, r: 1 }] });
  assert.ok(all.some((e) => e.type === 'hop' && e.who === 'person') && all.some((e) => e.type === 'hop' && e.who === 'thing'));
});
test('leaning on it pushes the car off and slows it', () => {
  const { all } = drive({ seconds: 12, act: (p, t, s) => { p.x = line.at(s.s).x; p.z = line.at(s.s).z + 2; } });
  const k = all.find((e) => e.type === 'kick');
  assert.ok(k.z > 3 && k.up === 0);
});
test('it goes back to the top only when the player is far', () => {
  const near = drive({ seconds: 200 });
  assert.notEqual(near.it.state.mode, 'run');
  const far = drive({ seconds: 200, act: (p, t) => { if (t > 100) p.z = 900; } });
  assert.equal(far.it.state.mode, 'wait');
  assert.equal(far.it.state.s, 6);
});
