// LC_ALL=C node --test waterfront/robot-uprising/realism.spec-node.mjs
// The owner, 2026-12-25: "The explosions could be a lot cooler and more extreme and fun, just like the photo", "we had a whole
// transformation from human to robot. We need to bring that back. It'd be really nice to see these guys start running at
// you. Full speed, and then you need to reload". Written before the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TUNE, createUprising, hit, rise, step, targets } from './uprising.mjs';
import { createWaves, stepWaves, waveOf } from './waves.mjs';
import { GUNS, createCell } from './guns.mjs';
import { KINDS, SHEET, createPicker, pictureAt } from './explosions.js';

const DT = 1 / 60, MPH = 2.23694;
const world = (over = {}) => ({ player: { x: 0, y: 0, z: 0 }, car: null, people: () => [], ground: () => 0, solid: () => false, sees: () => true, view: 0, ...over });
/** People on the walks round the player: some near, some far, in front of him (north) and behind. */
const street = (n = 24, seed = 5) => { let k = seed; const rnd = () => { k = (k * 16807) % 2147483647; return k / 2147483647; }; return Array.from({ length: n }, (_, i) => { const a = rnd() * Math.PI * 2, d = 5 + rnd() * 55; return { id: i, x: Math.sin(a) * d, z: -Math.cos(a) * d, y: 0, heading: rnd() * 6, v: 1.3, mode: 'walk' }; }); };
function run(s, w, ctx, seconds, each) {
  for (let i = 0; i < seconds * 60; i++) { stepWaves(w, s, DT, ctx); step(s, DT, ctx); const now = [...w.events, ...s.events]; w.events.length = s.events.length = 0; if (each?.(i * DT, now) === false) return; }
}

test('the change: at least three people nearby, one after the other, 2.5 to 3.5 s each, the nearest in the picture first; then the stare', () => {
  for (const seed of [1, 2, 3, 4]) {
    const s = createUprising(seed), w = createWaves(seed), crowd = street(24, seed + 4), ctx = world({ people: () => crowd }); rise(s);
    const began = [], took = []; let warned = null, left = 0;
    run(s, w, ctx, 14, (t, now) => {
      for (const e of now) { if (e.type === 'turn' && warned === null) began.push({ t, r: e.robot, d: Math.hypot(e.robot.x, e.robot.z) }); if (e.type === 'warn') { warned = t; left = [...s.robots.values()].filter((r) => r.phase === 'turn').length; } }
      for (const b of began) if (!b.over && b.r.phase !== 'turn') { b.over = true; took.push(t - b.t); }
      return warned === null || t < warned + .1;
    });
    assert.ok(began.length >= 3, `${began.length} changed`); assert.equal(left, 0, 'the stare begins when the changes are done');
    for (let i = 1; i < began.length; i++) assert.ok(began[i].t - began[i - 1].t > .18, 'not two at once');
    for (const t of took) assert.ok(t >= 2.5 && t <= 3.5, `${t} s`);
    const inFront = crowd.filter((p) => p.z < 0 && Math.abs(p.x) < -p.z * 1.2), nearest = Math.min(...inFront.map((p) => Math.hypot(p.x, p.z)));
    assert.ok(Math.abs(began[0].d - nearest) < .5, `the first is the nearest one he sees (${began[0].d} ${nearest})`);
    assert.ok(warned < 8, `the stare comes after ${warned} s`);
  }
});
test('nobody near: no wait for a change that does not come', () => {
  const s = createUprising(2), w = createWaves(2); rise(s); let warned = null;
  run(s, w, world(), 5, (t, now) => { if (now.some((e) => e.type === 'warn')) warned ??= t; }); assert.ok(warned !== null && warned < 1.5, String(warned));
});
test('the body tells it: metal comes through in the middle of the change, and it ends with a jerk', () => {
  const s = createUprising(1), ctx = world({ people: () => [{ id: 1, x: 6, z: 0, y: 0 }] }); rise(s); let snap = 0, jerk = null; const seen = [];
  for (let i = 0; i < 60 * 5; i++) { step(s, DT, ctx); const r = s.robots.get(1); for (const e of s.events) if (e.type === 'jerk') { snap++; jerk = r.t / TUNE.turn; } s.events.length = 0; if (r?.phase === 'turn') { seen.push(r.morph); assert.ok(r.v < 1.5); } }
  assert.equal(snap, 1); assert.ok(jerk > .6 && jerk < .9); assert.equal(seen[0], 0); assert.ok(seen.at(-1) >= 1);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] >= seen[i - 1]);
});

test('they sprint: 18 mph or more in the open, up to speed within a second, four or more at once in wave 1, no two alike', () => {
  const s = createUprising(3), w = createWaves(3), crowd = street(24, 9), ctx = world({ people: () => crowd }); rise(s); s.health = 1e9;
  let most = 0, came = null; const top = new Map(), from = new Map();
  run(s, w, ctx, 22, (t, now) => {
    s.health = TUNE.health; if (now.some((e) => e.type === 'attack')) came = t;
    let fast = 0;
    for (const r of s.robots.values()) { if (r.phase !== 'hunt') continue; const mph = r.v * MPH; if (mph >= 18) { fast++; if (came !== null && !from.has(r.id)) from.set(r.id, t - came); } if (Math.hypot(r.x, r.z) > 9) top.set(r.id, Math.max(top.get(r.id) ?? 0, mph)); }
    most = Math.max(most, fast);
  });
  assert.ok(most >= 4, `${most} at once`);
  assert.ok(Math.min(...from.values()) <= 1.05, `first at speed after ${Math.min(...from.values())} s`);
  const speeds = [...top.values()].filter((v) => v > 14); assert.ok(speeds.length >= 4); assert.ok(new Set(speeds.map((v) => v.toFixed(1))).size >= 3, 'not all alike');
  assert.ok(Math.max(...speeds) < 24.6, 'slower than the player at his fastest');
});
/** Someone who aims well: turns to the nearest that comes, needs a moment for each new one, hits 5 of 6, reloads when empty. */
function fightOne(seed) {
  const s = createUprising(seed), w = createWaves(seed), crowd = street(20, seed * 7 + 1), ctx = world({ people: () => crowd }), g = GUNS[0], cell = createCell(g); rise(s);
  let wait = 0, on = null, settle = 0, won = null, empty = 0, was = false, k = seed; const rnd = () => { k = (k * 16807) % 2147483647; return k / 2147483647; };
  run(s, w, ctx, 90, (t, now) => {
    for (const e of now) { if (e.type === 'fall' || e.type === 'overrun') won ??= false; if (e.type === 'held') won ??= true; }
    cell.step(DT); if (cell.at !== null && !was) empty++; was = cell.at !== null; wait -= DT; settle -= DT;
    const list = targets(s).filter((r) => Math.hypot(r.x, r.z) < 45).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
    if (!list.includes(on)) { const before = on; on = list[0] ?? null; if (on) settle = .28 + (before ? .25 : .4) * rnd(); }
    if (on && settle <= 0 && wait <= 0 && cell.ready()) { cell.spend(); wait = g.every; if (rnd() < 5 / 6) hit(s, on, g.damage); }
    return won === null;
  });
  return { won, empty };
}
test('and the player still wins: 8 of 10 fights of wave 1 with steady aim, and the gun runs empty in most of them', () => {
  const all = Array.from({ length: 10 }, (_, i) => fightOne(i + 1)), won = all.filter((f) => f.won).length;
  assert.ok(won >= 8, `${won} of 10`); assert.ok(all.filter((f) => f.empty).length >= 8, JSON.stringify(all));
});

test('reload: one press at any time, 1.2 to 1.6 s until it shoots again; an empty gun does it by itself a little later', () => {
  const g = GUNS[0], c = createCell(g); assert.ok(g.reload >= 1.2 && g.reload <= 1.6);
  const until = () => { let t = 0; do { c.step(DT); t += DT; } while (!c.ready() && t < 5); return t; };
  c.change(); assert.equal(c.at, null, 'a full one stays in');
  for (let i = 0; i < 10; i++) c.spend(); c.change(); assert.equal(c.at, 0); assert.ok(!c.ready()); let t = until(); assert.ok(t >= 1.2 && t <= 1.6, String(t)); assert.equal(c.share, 1);
  while (c.ready()) c.spend(); assert.equal(c.at, null, 'empty: first the dry click'); c.change(); t = until(); assert.ok(t <= 1.6);
  while (c.ready()) c.spend(); t = until(); assert.ok(t > 1.6 && t < 2, String(t));
});
test('holding the trigger empties the gun before the first wave is over', () => { const g = GUNS[0], need = waveOf(1).all * Math.ceil(TUNE.hp / g.damage); assert.ok(g.cell < need, `${g.cell} shots, ${need} needed`); });

test('explosions: three kinds, never one twice in a row, about one in eight is huge; the pictures run in order', () => {
  let k = 11; const rnd = () => { k = (k * 16807) % 2147483647; return k / 2147483647; }, pick = createPicker(rnd); let last = null, huge = 0; const seen = new Set();
  for (let i = 0; i < 4000; i++) { const p = pick(); assert.notEqual(p.kind, last); last = p.kind; seen.add(p.kind); huge += p.huge; if (p.huge) assert.ok(p.size > 1.5); }
  assert.equal(seen.size, KINDS.length); assert.ok(KINDS.length >= 3); assert.ok(huge > 400 && huge < 620, String(huge));
  let was = -1; for (let t = 0; t < SHEET.time; t += DT) { const { i, mix } = pictureAt(t), p = i + mix; assert.ok(p >= was && p <= SHEET.frames - 1); was = p; }
});

test('the public site gets the heavy gun: a file that is only in public/ is not shipped by itself', async () => {
  const { readFileSync } = await import('node:fs'), shipped = new Set(readFileSync(new URL('../public-assets.txt', import.meta.url), 'utf8').split('\n'));
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8'), asked = [...main.matchAll(/CITY_ASSET_ROOT \+ '(models\/robot-uprising\/[^']+)'/g)].map((m) => m[1]);
  assert.ok(asked.length > 0); for (const file of asked) assert.ok(shipped.has(file), file);
});
