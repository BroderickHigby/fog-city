// Limited ammo (owner, 2026-12-29: "I should have a limited amount of ammo as well"; issue 821).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AMMO, GUNS, ammoLine, createCell, shotOf } from './guns.mjs';

const DT = 1 / 60, byId = (id) => GUNS.find((g) => g.id === id);
/** Fires the first kind of shot with `gap` s between tries until nothing comes for 30 s: how many shots went. */
function emptyOut(gun, gap) {
  const c = createCell(gun), uses = shotOf(gun, 0).uses ?? 1; let shots = 0, idle = 0, t = 0;
  while (idle < 30) { c.step(DT); t += DT; idle += DT; if (t >= gap && c.ready()) { c.spend(uses); shots++; t = 0; idle = 0; } }
  return { shots, c };
}

test('every gun runs dry after its magazines, whatever the time between shots: 48, 24 and 90', () => {
  assert.deepEqual(Object.fromEntries(GUNS.map((g) => [g.id, g.cell * g.cells])), { ray: 90, shotgun: 24, pistol: 48 });
  for (const g of GUNS) for (const gap of [shotOf(g, 0).every, 2, 9]) {
    const { shots, c } = emptyOut(g, gap);
    assert.equal(shots, g.cell * g.cells, `${g.id} every ${gap} s`); assert.equal(c.dry, true); assert.equal(c.ready(), false);
  }
  assert.equal(AMMO.pistol.cell, 12); assert.equal(AMMO.shotgun.cell, 6); assert.equal(AMMO.ray.cell, 18);
});

test('an empty magazine fills from the spare by itself after its reload; an early reload keeps the total', () => {
  for (const g of GUNS) {
    const c = createCell(g);
    for (let i = 0; i < g.cell; i++) c.spend();
    assert.equal(c.left, 0); assert.equal(c.spare, g.cell * (g.cells - 1));
    let t = 0; while (!c.ready() && t < 5) { c.step(DT); t += DT; }
    assert.ok(t > g.reload && t < g.reload + g.empty + .1, `${g.id}: ${t.toFixed(2)} s`);
    assert.equal(c.left, g.cell); assert.equal(c.spare, g.cell * (g.cells - 2));
    c.spend(); c.spend(); c.spend(); const before = c.left + c.spare; c.change(); while (c.at !== null) c.step(DT);
    assert.equal(c.left, g.cell, 'a full magazine'); assert.equal(c.left + c.spare, before, 'nothing made, nothing lost');
  }
});

test('nothing comes back by itself; fill() (a pack) gives the full magazine and spare', () => {
  const g = byId('pistol'), c = createCell(g);
  while (!c.dry) { c.step(DT); if (c.ready()) c.spend(); }
  for (let i = 0; i < 60 * 120; i++) c.step(DT);
  assert.equal(c.dry, true, 'still empty after two minutes'); assert.equal(c.charge, 0);
  c.fill(); assert.equal(c.left, 12); assert.equal(c.spare, 36); assert.equal(c.charge, 1);
});

test('the count by the sight: magazine and spare, amber when low or reloading, EMPTY in red when nothing is left', () => {
  const g = byId('pistol'), c = createCell(g);
  assert.deepEqual(ammoLine(g, c), { big: '12', small: '/ 36', look: '' });
  for (let i = 0; i < 9; i++) c.spend();
  assert.deepEqual(ammoLine(g, c), { big: '3', small: '/ 36', look: 'low' });
  c.change(); assert.equal(ammoLine(g, c).look, 'reload');
  while (!c.dry) { c.step(DT); if (c.ready()) c.spend(); }
  assert.deepEqual(ammoLine(g, c), { big: 'EMPTY', small: 'find a blue pack', look: 'empty' });
  assert.equal(ammoLine(null, c), null);
});
