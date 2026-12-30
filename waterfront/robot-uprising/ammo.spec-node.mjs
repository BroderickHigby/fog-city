// Limited ammo (owner, 2026-12-29: "I should have a limited amount of ammo as well"; issue 821).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AMMO, GUNS, ammoLine, createCell, createDrumWatch, shotOf } from './guns.mjs';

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

test('he has learned to reload once a magazine went in before his eyes: not when he takes another gun in the middle of it, nor when a pack fills the gun', () => {
  const guns = GUNS.map((g) => [g, createCell(g)]), at = (id) => guns.find(([g]) => g.id === id), step = (watch, id, seconds) => { const said = []; for (let t = 0; t < seconds; t += DT) { for (const [, c] of guns) c.step(DT); const w = watch(...at(id)); if (w) said.push(w); } return said; };
  const [ray, cell] = at('ray'); let watch = createDrumWatch();
  cell.spend(5); cell.change(); assert.deepEqual(step(watch, 'ray', .5), ['starts']); assert.deepEqual(step(watch, 'ray', ray.reload), ['done']);
  cell.spend(5); cell.change(); assert.deepEqual(step(watch, 'ray', .5), ['starts']); assert.deepEqual(step(watch, 'pistol', ray.reload), [], 'he holds the pistol: the magazine of the other gun goes in unseen'); assert.deepEqual(step(watch, 'ray', .2), []);
  cell.spend(5); cell.change(); assert.deepEqual(step(watch, 'ray', .5), ['starts']); cell.fill(); assert.deepEqual(step(watch, 'ray', .2), [], 'a blue pack filled it');
  // (two guns one after the other, each in the middle of its own change: each is heard)
  const [, second] = at('pistol'); cell.spend(5); cell.change(); second.spend(5); second.change(); watch = createDrumWatch();
  assert.deepEqual(step(watch, 'ray', .1), ['starts']); assert.deepEqual(step(watch, 'pistol', .1), ['starts']); assert.equal(watch(null, null), null);
});
