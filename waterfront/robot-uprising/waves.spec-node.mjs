// LC_ALL=C node --test waterfront/robot-uprising/waves.spec-node.mjs
// The owner, 2026-12-25: "There should be battery packs floating randomly and the robots should come in waves and have a
// kill count in the top right with a wave count as well". Written before the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createUprising, coming, hit, lower, rise, step, targets, TUNE } from './uprising.mjs';
import { WAVE, createWaves, place, stepWaves, waveOf } from './waves.mjs';
import { PACK, createPacks, stepPacks } from './packs.mjs';
import { GUNS, createCell } from './guns.mjs';

const DT = 1 / 60;
const world = (over = {}) => ({ player: { x: 0, y: 0, z: 0 }, car: null, people: () => [], ground: () => 0, solid: () => false, sees: () => true, ...over });
/** A fight of `seconds`; every robot that can be hit is beaten once it has lived `life` s. */
function fight(ctx, { seconds, life = 2, seed = 3, each }) {
  const s = createUprising(seed), w = createWaves(seed), born = new Map(); rise(s);
  for (let i = 0; i < seconds * 60; i++) {
    stepWaves(w, s, DT, ctx); step(s, DT, ctx); s.health = 100;
    for (const r of targets(s)) { if (!born.has(r)) born.set(r, s.t); if (s.t - born.get(r) > life) hit(s, r, 99); }
    each?.(s, w); s.events.length = w.events.length = 0;
  }
  return { s, w };
}

test('each of the first ten waves has more robots than the one before, and they get faster and tougher', () => {
  for (let n = 2; n <= 10; n++) { const a = waveOf(n - 1), b = waveOf(n); assert.ok(b.all > a.all && b.pace >= a.pace && b.hp >= a.hp && b.at >= a.at, 'wave ' + n); }
  assert.ok(waveOf(50).at <= 26, 'never more at once than the game can draw at full rate');
});

test('the next wave starts only when the last robot of the wave is beaten, 5 to 10 s later, and each start is told once', () => {
  let last = 0, told = []; const gaps = [], sizes = []; let before = 0;
  const { s, w } = fight(world(), { seconds: 150, each(s, w) {
    if (coming(s)) last = s.t;
    for (const e of w.events) if (e.type === 'wave') { if (told.length) gaps.push(s.t - last); told.push(e.n); sizes.push(s.broken - before); before = s.broken; }
  } });
  assert.ok(told.length >= 5, 'waves: ' + told); assert.deepEqual(told, told.map((_, i) => i + 1));
  for (const g of gaps) assert.ok(g >= 5 && g <= 10, 'pause ' + g.toFixed(1));
  for (let n = 1; n < told.length; n++) assert.equal(sizes[n], waveOf(n).all, 'all of wave ' + n);
  assert.equal(w.n, told.at(-1)); assert.ok(s.broken > 60);
});

test('no robot puts itself together nearer than 60 ft', () => {
  let made = 0;
  fight(world(), { seconds: 60, each(s) { for (const e of s.events) if (e.type === 'scrap') { made++; assert.ok(Math.hypot(e.robot.x, e.robot.z) >= 18.3); } } });
  assert.ok(made > 20);
});

test('people nearby are part of the wave: they turn first, and scrap makes up the number', () => {
  const people = Array.from({ length: 30 }, (_, i) => ({ id: i, x: 6 + i, z: 4, y: 0 })), kinds = { turn: 0, scrap: 0 };
  let first = null; fight(world({ people: () => people }), { seconds: 8, life: 99, each(s, w) { for (const e of s.events) if (e.type in kinds) kinds[e.type]++; first ??= w.n; } });
  assert.equal(first, 1); assert.ok(kinds.turn >= 4); assert.equal(kinds.turn + kinds.scrap, waveOf(1).all);
});

test('shot, blown up by another, run over: each robot counts once', () => {
  let gone = new Set(); const { s } = fight(world(), { seconds: 40, each(s) { for (const e of s.events) if (e.type === 'broke' && e.how !== 'calm') { assert.ok(!gone.has(e.robot)); gone.add(e.robot); } } });
  assert.equal(s.broken, gone.size); assert.ok(s.broken >= 20);
});

test('the gun put away: no more robots come, and when the last is beaten it is over', () => {
  const s = createUprising(4), w = createWaves(4), ctx = world(); rise(s);
  for (let i = 0; i < 240; i++) { stepWaves(w, s, DT, ctx); step(s, DT, ctx); s.health = 100; }
  lower(s); const n = s.robots.size; assert.ok(n > 0);
  for (let i = 0; i < 300; i++) { stepWaves(w, s, DT, ctx); step(s, DT, ctx); s.health = 100; assert.ok(s.robots.size <= n); }
  for (let i = 0; i < 900; i++) { for (const r of targets(s)) hit(s, r, 99); stepWaves(w, s, DT, ctx); step(s, DT, ctx); }
  assert.equal(s.on, false); assert.equal(s.robots.size, 0); assert.equal(w.n, 0, 'the next fight begins with wave 1');
});

test('robots he leaves behind in the car come again ahead of him: a wave never gets stuck', () => {
  const car = { x: 0, y: 0, z: 0, heading: 0, speed: 15, hl: 2.3, hw: .95 }, ctx = world({ car, player: car });
  let ahead = 0, made = 0; const { w } = fight(ctx, { seconds: 60, life: 6, each(s) { car.z -= 15 * DT; for (const e of s.events) if (e.type === 'scrap') { made++; ahead += e.robot.z < car.z; } } });
  assert.ok(w.n >= 2, 'wave ' + w.n); assert.ok(ahead > made * .9);
  // A robot in a closed yard does not stop the game.
  const s2 = fight(world({ solid: (x, z) => Math.abs(Math.hypot(x, z) - 12) < .8 }), { seconds: 90, life: 999 }); assert.ok(coming(s2.s) <= waveOf(1).at);
});

// ---- battery packs
const street = () => { let k = 0; return { spot: (rnd) => { k++; const a = rnd() * Math.PI * 2, d = 20 + rnd() * 65; return { x: Math.sin(a) * d, z: Math.cos(a) * d, y: 0 }; } }; };
test('during a fight at least three packs float within 300 ft, at places that change from game to game', () => {
  const at = (seed) => { const p = createPacks(seed), ctx = { ...street(), player: { x: 0, y: 0, z: 0 }, car: null, fight: true, empty: false }; for (let i = 0; i < 120; i++) stepPacks(p, DT, ctx); return p.list; };
  const a = at(1), b = at(2);
  for (const l of [a, b]) { assert.ok(l.length >= 3); for (const k of l) assert.ok(Math.hypot(k.x, k.z) <= 91); for (const k of l) for (const q of l) if (k !== q) assert.ok(Math.hypot(k.x - q.x, k.z - q.z) > PACK.apart); }
  assert.notDeepEqual(a.map((k) => k.x), b.map((k) => k.x));
});
test('walking or driving through a pack takes it at once, and another comes somewhere else', () => {
  for (const car of [null, { x: 0, z: 0, heading: 0, hl: 2.3, hw: .95 }]) {
    const p = createPacks(5), me = { x: 0, y: 0, z: 0 }, ctx = { ...street(), player: car ? Object.assign(car, { y: 0 }) : me, car, fight: true, empty: false };
    for (let i = 0; i < 120; i++) stepPacks(p, DT, ctx);
    const k = p.list[0]; Object.assign(ctx.player, { x: k.x + (car ? 1.2 : .5), z: k.z }); p.events.length = 0;
    stepPacks(p, DT, ctx); assert.equal(p.events.filter((e) => e.type === 'taken').length, 1); assert.ok(!p.list.includes(k));
    for (let i = 0; i < 60 * (PACK.again + 2); i++) stepPacks(p, DT, ctx); assert.ok(p.list.length >= 3);
  }
});
test('packs follow a player who drives on, and go when the fight is over', () => {
  const p = createPacks(6), me = { x: 0, y: 0, z: 0 }, base = street(), ctx = { spot: (r) => { const q = base.spot(r); return { x: q.x + me.x, z: q.z, y: 0 }; }, player: me, car: null, fight: true, empty: true };
  for (let i = 0; i < 60 * 40; i++) { me.x += .4; stepPacks(p, DT, ctx); if (i > 120) assert.ok(p.list.some((k) => Math.hypot(k.x - me.x, k.z) < 91), 'none near at ' + i); }
  ctx.fight = false; for (let i = 0; i < 120; i++) stepPacks(p, DT, ctx); assert.equal(p.list.length, 0);
});
test('a player who runs or drives through a fight has three packs within 300 ft at every moment (issue 465)', () => {
  for (const speed of [7, 11, 18]) for (const seed of [1, 2, 3]) {
    const p = createPacks(seed), me = { x: 0, y: 0, z: 0 }, base = street(), ctx = { spot: (r) => { const q = base.spot(r); return { x: q.x + me.x, z: q.z, y: 0 }; }, player: me, car: null, fight: true, empty: false };
    for (let i = 0; i < 60 * 30; i++) {
      me.x += speed * DT; stepPacks(p, DT, ctx); if (i < 60) continue;
      const near = p.list.filter((k) => Math.hypot(k.x - me.x, k.z) <= 91.44).length; assert.ok(near >= 3, `${near} packs near after ${(i / 60).toFixed(1)} s at ${speed} m/s`);
    }
  }
});
test('the charge runs down while he fires and a pack fills it; nothing charges by itself (limited ammo, issue 821)', () => {
  const g = GUNS[0], c = createCell(g); let t = 0;
  const fire = (seconds) => { let n = 0; for (let i = 0; i < seconds * 60; i++) { c.step(DT); t += DT; if (i % 6 === 0 && c.ready()) { c.spend(); n++; } } return n; };
  assert.equal(c.charge, 1); fire(5); assert.ok(c.charge < .85 && c.charge > .5, String(c.charge));
  while (!c.dry && t < 60) fire(1); assert.ok(t > 10 && t < 30, 'lasts ' + t.toFixed(0) + ' s of fire');
  assert.equal(fire(20), 0, 'empty stays empty');
  c.fill(); assert.equal(c.charge, 1); let wait = 0; while (!c.ready() && wait < 1) { c.step(DT); wait += DT; } assert.ok(wait < .5, 'ready ' + wait);
  for (const other of GUNS.slice(1)) assert.ok(other.cell > 0, other.id + ' has a magazine too');
});
// (Dec 30: the plaza of the Ferry Building lies 0.6 m over the terrain. Asked near the player's height on the street, it is a roof, and whoever is put there stands in the paving up to the knees)
test('a robot that gathers on a plaza higher than the street stands on it, and one under a roof stays under it', () => {
  // The ground as the game gives it: near a height, a deck at most half a meter higher than that.
  const over = (terrain, deck) => (x, z, y) => (deck <= y + .5 ? deck : terrain);
  for (const [street, terrain, deck, stands] of [[2.1, 2.1, 2.7, 2.7], [2.1, 5, 5.15, 5.15], [2.1, 2.1, 2.25, 2.25], [2.1, 2.1, 7, 2.1], [2.1, -.4, 2.1, 2.1]]) {
    const w = createWaves(5), ctx = { player: { x: 0, y: street, z: 0 }, car: null, ground: over(terrain, deck), solid: () => false, sees: () => true, view: 0 }; let seen = 0;
    for (let i = 0; i < 40; i++) { const p = place(w, ctx); if (p) { seen++; assert.ok(Math.abs(p.y - stands) < .01, `on a street at ${street} m: put at ${p.y} m, one stands at ${stands} m there`); } }
    assert.ok(seen > 20);
  }
});
