// "The robot parts need to explode when they get shot": the part he hits comes off, the robot fights on without it,
// the last hit throws the rest, and the person who comes back is whole.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createUprising, rise, calm, step, targets, hit, partAt, LOST, TUNE } from './uprising.mjs';
import { GUNS, firstHit, unit } from './guns.mjs';

const DT = 1 / 60;
const world = (people, over = {}) => ({ player: { x: 0, y: 0, z: 0 }, car: null, people: () => people, ground: () => 0, solid: () => false, ...over });
const run = (s, ctx, seconds, each) => { for (let i = 0; i < seconds * 60; i++) { step(s, DT, ctx); each?.(s); } };
/** One robot that stands `z` m north of the player and looks at them. */
function one(z = -30, at = {}) {
  const people = [{ id: 1, x: 0, z, y: 0, heading: 0, v: 0, mode: 'walk' }], s = createUprising(3), ctx = world(people, at);
  rise(s); s.wave = 79; run(s, ctx, TUNE.turn + .1); s.events.length = 0;
  const r = s.robots.get(1); r.heading = Math.PI;
  return { s, r, ctx };
}
/** A point on the robot: `right` of its own middle and `up` from the ground (m). */
const on = (r, right, up) => ({ x: r.x - (-Math.cos(r.heading)) * right, y: r.y + up, z: r.z + Math.sin(r.heading) * right });
const PLACES = { head: [0, 1.62], chest: [0, 1.25], armR: [.24, 1.2], armL: [-.24, 1.2], legR: [.1, .5], legL: [-.1, .5] };

test('each part he hits is the part that comes off, whichever way the robot faces', () => {
  for (const [part, [right, up]] of Object.entries(PLACES)) for (const heading of [0, 1, Math.PI, -2]) {
    const { s, r } = one(); r.heading = heading;
    assert.equal(partAt(r, on(r, right, up)), part, `${part} at ${heading}`);
    hit(s, r, GUNS.find((g) => g.ray).damage, { x: 0, z: 0 }, on(r, right, up));
    const e = s.events.filter((x) => x.type === 'part');
    assert.deepEqual(e.map((x) => x.part), [part]); assert.equal(r.lost, LOST[part]);
  }
});

test('a shot takes the part it meets first, from every side: from its right the right arm and leg, from its left the left ones (issue 466, test 1)', () => {
  // (where the parts are seen: from the side the near arm hides the chest, and the near leg the far one)
  const SEEN = { front: [0, ['head', 'chest', 'armR', 'armL', 'legR', 'legL']], back: [Math.PI, ['head', 'chest', 'armR', 'armL', 'legR', 'legL']], 'half right': [Math.PI / 4, ['head', 'chest', 'armR', 'legR']], right: [Math.PI / 2, ['head', 'armR', 'legR']], left: [-Math.PI / 2, ['head', 'armL', 'legL']] };
  const gun = GUNS.find((g) => g.ray);
  for (const [side, [turn, parts]] of Object.entries(SEEN)) for (const part of parts) for (const heading of [0, 1, Math.PI, -2]) {
    const { s, r } = one(); r.heading = heading; const at = on(r, ...PLACES[part]), from = heading + turn;
    const o = { x: r.x + Math.sin(from) * 12, y: r.y + 1.5, z: r.z - Math.cos(from) * 12 }, d = unit({ x: at.x - o.x, y: at.y - o.y, z: at.z - o.z }), met = firstHit([r], o, d, 60);
    assert.ok(met, `${part} from ${side}`);
    hit(s, r, gun.damage, { x: d.x * 2, z: d.z * 2 }, { x: o.x + d.x * met.along, y: o.y + d.y * met.along, z: o.z + d.z * met.along });
    assert.deepEqual(s.events.filter((e) => e.type === 'part').map((e) => e.part), [part], `${part} from ${side}, heading ${heading}`);
  }
});

test('what has come off is not in the way any more: from its right the arm, then the chest, then the other arm', () => {
  const { s, r } = one(); r.heading = 1; const d = { x: -Math.cos(r.heading), z: -Math.sin(r.heading) };
  for (let i = 0; i < 3; i++) { r.hp = TUNE.hp; hit(s, r, GUNS.find((g) => g.ray).damage, d, on(r, 0, 1.2)); }
  assert.deepEqual(s.events.filter((e) => e.type === 'part').map((e) => e.part), ['armR', 'chest', 'armL']);
});

test('every shot of the ray gun takes something off, and the last one breaks the rest, counted once', () => {
  const gun = GUNS.find((g) => g.ray);
  for (const [right, up] of Object.values(PLACES)) {
    const { s, r } = one(); let shots = 0;
    while (r.phase !== 'down' && shots < 20) { shots++; const had = r.lost, broke = hit(s, r, gun.damage, { x: 0, z: 0 }, on(r, right, up)); if (!broke) assert.notEqual(r.lost, had, `shot ${shots}`); }
    assert.equal(shots, Math.ceil(TUNE.hp / gun.damage)); assert.equal(s.broken, 1);
    assert.equal(s.events.filter((e) => e.type === 'part').length, shots - 1);
    assert.equal(s.events.filter((e) => e.type === 'broke').length, 1);
  }
});

test('one small pellet takes nothing off; a hit from nowhere (a blast beside it) still finds a part', () => {
  const { s, r } = one(); hit(s, r, .1, undefined, on(r, 0, 1.2)); assert.equal(r.lost, 0);
  hit(s, r, 1); assert.notEqual(r.lost, 0);
});

test('it fights on without the part: no right arm, no shots; one leg, slower; no legs, it crawls and still comes', () => {
  const gone = (parts) => { const w = one(-32); for (const p of parts) w.r.lost |= LOST[p]; return w; };
  const pace = (parts) => { const w = gone(parts); w.r.wait = 99; const z = w.r.z; run(w.s, w.ctx, 2); return Math.abs(w.r.z - z) / 2; };
  const all = pace([]), one1 = pace(['legR']), none = pace(['legR', 'legL']);
  assert.ok(one1 < all * .8 && one1 > all * .4, `${one1} of ${all}`); assert.ok(none < one1 && none > 1, `${none}`);
  for (const [parts, shoots] of [[[], true], [['armL'], true], [['head'], true], [['armR'], false]]) {
    const w = gone(parts); let n = 0; w.r.wait = .01;
    run(w.s, w.ctx, 3.5, (s) => { n += s.events.filter((e) => e.type === 'shoot').length; s.events.length = 0; });
    assert.equal(n > 0, shoots, String(parts));
  }
  const w = gone(['legR', 'legL']); let struck = 0; run(w.s, w.ctx, 25, (s) => { struck += s.events.filter((e) => e.type === 'struck').length; s.events.length = 0; });
  assert.ok(struck > 0);
});

test('one that crawls is hit where it is: low, and not over its head', () => {
  const { s, r, ctx } = one(-20); r.lost = LOST.legR | LOST.legL; r.wait = 99; run(s, ctx, 1);
  const o = { x: 0, y: 1.5, z: 0 }, to = (up) => unit({ x: r.x, y: r.y + up - 1.5, z: r.z });
  assert.ok(firstHit([r], o, to(.5), 60)); assert.equal(firstHit([r], o, to(1.5), 60), null);
  assert.equal(partAt(r, { x: r.x, y: r.y - r.drop + 1.62, z: r.z }), 'head');
});

test('whoever turns back into a person is whole again before the skin is back, and people lose nothing', () => {
  const { s, r, ctx } = one(-10); hit(s, r, 1, undefined, on(r, .24, 1.2)); hit(s, r, 1, undefined, on(r, 0, 1.62));
  assert.ok(r.lost); calm(s); let mend = 0, bare = false;
  run(s, ctx, 6, (u) => { mend += u.events.filter((e) => e.type === 'mend').length; u.events.length = 0; if (r.lost && r.morph < .3) bare = true; });
  assert.equal(mend, 1); assert.equal(r.lost, 0); assert.equal(bare, false);
  const t = one(-10); t.r.phase = 'turn'; t.r.morph = .7; hit(t.s, t.r, 1, undefined, on(t.r, .24, 1.2));
  assert.equal(t.r.lost, 0); // (still half a person: the hit stops it, and takes nothing off)
  const b = one(-10); hit(b.s, b.r, 1, undefined, on(b.r, .24, 1.2)); hit(b.s, b.r, 9); run(b.s, b.ctx, TUNE.down + 1);
  assert.equal(b.r.lost, 0);
});
