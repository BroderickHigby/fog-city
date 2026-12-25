// The owner, 2026-12-25: "It just can't be a continuous beam", "track beams", "make him ... shoot different things", and
// "if you shoot one robot, the other robot can't explode. It needs to be the robot that was shot explodes."
import test from 'node:test';
import assert from 'node:assert/strict';
import { TUNE, createUprising, hit, rise, step } from './uprising.mjs';
import { GUNS, createCell, shotOf } from './guns.mjs';

const DT = 1 / 60, RAY = GUNS.find((g) => g.id === 'ray');
/** Robots of metal in a row, `gap` m apart, that stand still 20 m from the player. */
function row(n, gap) {
  const people = Array.from({ length: n }, (_, id) => ({ id, x: 20, z: id * gap, y: 0 })), s = createUprising(2);
  const ctx = { player: { x: -20, y: 0, z: 0 }, car: null, people: () => people, ground: () => 0, solid: () => false };
  rise(s); s.wave = 80; step(s, DT, ctx);
  people.forEach((p) => Object.assign(s.robots.get(p.id), { phase: 'hunt', morph: 1, x: p.x, z: p.z, t: 0, wait: 99 }));
  s.events.length = 0; return { s, ctx };
}

for (const shot of RAY.shots) test(`${shot.kind}: only the robot that is hit burns, loses parts and explodes; those beside it lose nothing`, () => {
  const { s, ctx } = row(4, 1.1), broke = [], parts = [];
  for (let i = 0; i < 40 && s.robots.get(0).phase !== 'down'; i++) hit(s, s.robots.get(0), shot.damage, { x: shot.push, z: 0 }, null, shot.burn);
  for (let i = 0; i < 180; i++) { for (const e of s.events) { if (e.type === 'broke') broke.push(e.robot.id); if (e.type === 'part') parts.push(e.robot.id); } s.events.length = 0; step(s, DT, ctx); }
  assert.deepEqual(broke, [0]); assert.ok(parts.every((id) => id === 0)); assert.equal(s.broken, 1);
  for (const id of [1, 2, 3]) { const r = s.robots.get(id); assert.equal(r.hp, TUNE.hp, `robot ${id}`); assert.equal(r.lost, 0); assert.equal(r.fire, 0); assert.notEqual(r.phase, 'down'); }
});

test('a blast pushes the robots beside it, and none further off', () => {
  const { s, ctx } = row(3, 1.4), far = row(2, 9);
  const z = s.robots.get(1).z; hit(s, s.robots.get(0), 99); let most = 0; for (let i = 0; i < 20; i++) { step(s, DT, ctx); most = Math.max(most, s.robots.get(1).z - z); }
  assert.ok(most > .15, `pushed ${most.toFixed(2)} m`);
  hit(far.s, far.s.robots.get(0), 99); assert.equal(far.s.robots.get(1).phase, 'hunt');
});

test('a robot that is hit is on fire: more with each hit, all of it before it breaks, and out when it is a person again', () => {
  const { s, ctx } = row(1, 1), r = s.robots.get(0), shot = shotOf(RAY, 0); let last = 0;
  for (let i = 0; i < 3; i++) { hit(s, r, shot.damage, undefined, null, shot.burn); assert.ok(r.fire > last); last = r.fire; }
  assert.ok(r.fire >= .95, 'wrapped in it after three: ' + r.fire);
  for (let i = 0; i < 60; i++) step(s, DT, ctx); assert.ok(r.fire > .8, 'still burning a second later');
  for (let i = 0; i < 60 * 12; i++) step(s, DT, ctx); assert.equal(r.fire, 0);
  hit(s, r, .1, undefined, null, 1); hit(s, r, 99); for (let i = 0; i < (TUNE.down + .2) * 60; i++) step(s, DT, ctx);
  assert.equal(r.fire, 0, 'no person ever burns');
});

test('three kinds of shot, and none is a steady beam: clear air between two, as long as the shot itself or longer', () => {
  assert.deepEqual(RAY.shots.map((x) => x.kind), ['rapid', 'heavy', 'spread']);
  for (const s of RAY.shots) {
    const { long, wide, speed } = s.look, pause = s.every + (s.charge ?? 0), apart = pause * speed;
    assert.ok(apart >= 2 * long, `${s.kind}: ${long} m long, one each ${apart.toFixed(1)} m`);
    assert.ok(long / (2 * wide) >= 4, `${s.kind}: stretched, no ball`);
    assert.ok(speed >= 60 && speed <= 200, 'fast, and still seen');
  }
});

test('the three do different things', () => {
  const [rapid, heavy, spread] = RAY.shots;
  assert.ok(rapid.auto && 1 / rapid.every >= 10, 'automatic: ' + 1 / rapid.every);
  assert.ok(heavy.damage >= TUNE.hp, 'one is enough'); assert.ok(heavy.charge >= .4 && heavy.look.wide >= 2 * rapid.look.wide && heavy.look.long > rapid.look.long);
  assert.ok(spread.pellets >= 6 && spread.range < rapid.range / 2 && spread.look.long < rapid.look.long);
  assert.ok(heavy.kick > spread.kick && spread.kick > rapid.kick, 'the heavier the shot, the harder the kick');
  assert.equal(shotOf(RAY, 4), RAY.shots[1]); assert.equal(shotOf(GUNS[1], 2), GUNS[1], 'the other guns have one');
});

test('a heavy shot costs more of the cell, and a cell with less in it gives its last', () => {
  const c = createCell(RAY); for (const s of RAY.shots) { const had = c.left; c.spend(s.uses); assert.equal(had - c.left, s.uses); }
  while (c.left > 2) c.spend(1); const all = c.charge; c.spend(6); assert.equal(c.left, 0); assert.ok(c.charge < all && c.charge > 0); assert.notEqual(c.at, null);
});
