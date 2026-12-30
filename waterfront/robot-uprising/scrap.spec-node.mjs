// LC_ALL=C node --test waterfront/robot-uprising/scrap.spec-node.mjs
// Issue 550, tests 1, 3 and 4: what flies out of an explosion comes down on the street, also on a hill, some of it near, and burns there.
// Written before the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createEffects } from './effects.js';
import { TUNE } from './uprising.mjs';

const DT = 1 / 60, FEET = .3048;
const dice = (seed) => { let n = seed; return () => (n = (n * 16807 + 11) % 2147483647) / 2147483647; };
/** One explosion at (4, 2), told frame by frame: `each(t, what burns)`. */
function explode(seed, { ground = null, seconds = 6, each }) {
  const fx = createEffects(new T.Scene(), dice(seed), { ground }), y = ground?.(4, 2) ?? 0;
  fx.broke({ id: 1, x: 4, y, z: 2, heading: .7, drop: 0, lost: 0 }, 3, 1);
  for (let i = 1; i <= seconds * 60; i++) { fx.frame(DT); each(i * DT, fx.info().scrap); }
  fx.dispose();
}
/** The street: flat, and a hill that is as steep as San Francisco's steepest (31 feet in 100). */
const HILL = (x, z) => 12 + .27 * x - .15 * z;

test('at least 8 parts burn, at least 4 of them come down farther than 20 feet away, and each burns on the ground for 2 seconds or more', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const from = new Map(), to = new Map(), place = new Map();
    explode(seed, { seconds: 9, each(t, scrap) { for (const p of scrap) { if (!p.burn) continue; to.set(p.i, t); if (p.down && !from.has(p.i)) from.set(p.i, t); place.set(p.i, Math.hypot(p.x - 4, p.z - 2)); } } });
    assert.ok(to.size >= 8, `${to.size} burn`);
    assert.ok([...place.values()].filter((d) => d > 20 * FEET).length >= 4, JSON.stringify([...place.values()]));
    for (const [i, t] of to) assert.ok(from.has(i) && t - from.get(i) >= 2, `seed ${seed}: part ${i} burned ${t - from.get(i)} s on the ground`);
  }
});
test('2.5 seconds after the hit burning scrap lies in the picture: at least two pieces within 30 feet, in 30 of 30 explosions', () => {
  for (let seed = 1; seed <= 30; seed++) {
    let near = 0;
    explode(seed, { seconds: 2.6, each(t, scrap) { if (Math.abs(t - 2.5) < DT / 2) near = scrap.filter((p) => p.burn && p.down && Math.hypot(p.x - 4, p.z - 2) < 30 * FEET).length; } });
    assert.ok(near >= 2, `seed ${seed}: ${near}`);
  }
});
test('on a steep street every part comes down on the street: none floats, none lies under it, none flies through the hill', () => {
  for (let seed = 1; seed <= 12; seed++) {
    let deep = 0, last = [];
    explode(seed, { ground: HILL, seconds: 9, each(t, scrap) { last = scrap; for (const p of scrap) if (Math.hypot(p.x - 4, p.z - 2) < 38) deep = Math.max(deep, HILL(p.x, p.z) - p.y); } });
    assert.equal(last.length, 18);
    let lie = 0;
    for (const p of last) {
      const over = p.y - HILL(p.x, p.z), far = Math.hypot(p.x - 4, p.z - 2); if (far > 38) continue; // (what flies on is out of sight)
      lie++; assert.ok(p.rest && over > -.02 && over < .25, `seed ${seed}: part ${p.i} is ${over} m over the street, ${far} m away`);
    }
    assert.ok(lie >= 5, `${lie} lie on the street`);
    assert.ok(deep < .8, `seed ${seed}: ${deep} m under the street`);
  }
});
test('the marks of the fire lie on the street as it leans; a curb beside it does not tip them', () => {
  const lean = (ground) => {
    const fx = createEffects(new T.Scene(), dice(3), { ground }); fx.broke({ id: 1, x: 4, y: ground(4, 2), z: 2, heading: 0, drop: 0, lost: 0 }, 0, 0);
    const g = fx.group.getObjectByName('uprising:fire').geometry, { move, form, born } = g.attributes, out = [];
    for (let i = 0; i < form.count; i++) if (form.getZ(i) > 2.5 && born.getW(i) > -1) out.push([form.getZ(i), move.getX(i), move.getZ(i)]);
    fx.dispose(); return out;
  };
  const hill = lean(HILL); assert.ok(hill.length >= 5, `${hill.length} marks`);
  for (const [kind, x, z] of hill) assert.ok(Math.abs(x - .27) < .001 && Math.abs(z + .15) < .001, `kind ${kind}: ${x} ${z}`);
  for (const [, x, z] of lean((x) => (x > 4.6 ? .16 : 0))) assert.ok(Math.abs(x) < .001 && Math.abs(z) < .001, `${x} ${z}`);
});
test('a robot that takes its parts back, and one that is cleared away, leave the fire on the street: at least 4 fires farther than 20 feet burn for 2 seconds', () => {
  // (uprising.mjs TUNE: the parts of a person fly together 3.9 s after the hit, and it stands at 5; scrap of nobody is cleared away at 5)
  for (const [name, at, act] of [['a person again', 3.9, (fx, r) => fx.gather(r, 1.1)], ['cleared away', 5, (fx, r) => fx.sweep(r)]]) for (let seed = 1; seed <= 30; seed++) {
    const fx = createEffects(new T.Scene(), dice(seed)), r = { id: 1, x: 4, y: 0, z: 2, heading: .7, drop: 0, lost: 0 }, burnt = new Map(), far = new Map(); fx.broke(r, 3, 1);
    for (let i = 1; i <= 9 * 60; i++) {
      if (i === Math.round(at * 60)) act(fx, r);
      if (i === 5 * 60 && name === 'a person again') fx.whole(r);
      fx.frame(DT); const { scrap, fires = [] } = fx.info(), taken = i >= at * 60;
      for (const p of [...(taken ? [] : scrap.filter((p) => p.burn > 0 && p.down)), ...fires]) { burnt.set(p.i, (burnt.get(p.i) ?? 0) + DT); far.set(p.i, Math.hypot(p.x - 4, p.z - 2)); }
    }
    assert.equal(fx.info().fires?.length ?? 0, 0, 'the last fire has gone out'); fx.dispose();
    const good = [...burnt].filter(([i, s]) => s > 1.98 && far.get(i) > 20 * FEET).length;
    assert.ok(good >= 4, `${name}, seed ${seed}: ${good} fires; ${[...burnt.values()].map((s) => s.toFixed(1)).join(' ')} s`);
  }
});
test('on a steep street the sparks fly out of the fire: none jumps up to the street where it will land, and they bounce on it (97 of 100 less than 6 inches under it)', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const fx = createEffects(new T.Scene(), dice(seed), { ground: HILL }), y = HILL(4, 2); fx.broke({ id: 1, x: 4, y, z: 2, heading: .7, drop: 0, lost: 0 }, 3, 1);
    const g = fx.group.getObjectByName('uprising:sparks').geometry, to = g.attributes.to; let seen = 0, deep = 0;
    for (let i = 1; i <= 90; i++) {
      fx.frame(DT);
      for (let k = 0; k < g.instanceCount; k++) {
        const [x, h, z] = [to.getX(k), to.getY(k), to.getZ(k)]; seen++;
        if (i === 1) assert.ok(h < y + 2.6, `seed ${seed}: a spark is ${(h - y).toFixed(1)} m up after one frame`);
        if (h < HILL(x, z) - .5 * FEET) deep++;
      }
    }
    assert.ok(seen > 2000 && deep < seen * .03, `seed ${seed}: ${deep} of ${seen} under the street`); fx.dispose();
  }
});
test('a person who changes, a limb that comes off and a robot on fire: on a steep street their light lies on it, and their sparks bounce on it', () => {
  const r = () => ({ id: 1, x: 4, y: HILL(4, 2), z: 2, heading: .7, drop: 0, lost: 0, fire: 1, t: TUNE.turn / 2 });
  const many = (n, f) => (fx) => { const one = r(); for (let i = 0; i < n; i++) f(fx, one); };
  for (const [name, act, light] of [
    ['the body snaps upright', many(9, (fx, o) => fx.jerk(o)), true],
    ['the change', many(400, (fx, o) => fx.changing(o, new T.Vector3(o.x, o.y + 1.2, o.z), 1)), true],
    ['an arm comes off', many(9, (fx, o) => fx.tear(o, 'armR', 0, 0)), false],
    ['on fire', many(900, (fx, o) => fx.burn(o, DT, 5)), false],
  ]) {
    const fx = createEffects(new T.Scene(), dice(5), { ground: HILL }); act(fx);
    const { move, form, born } = fx.group.getObjectByName('uprising:fire').geometry.attributes, g = fx.group.getObjectByName('uprising:sparks').geometry, to = g.attributes.to; let lights = 0, seen = 0, deep = 0;
    for (let i = 0; i < form.count; i++) if (form.getZ(i) === 4.2 || Math.abs(form.getZ(i) - 4.2) < .01) if (born.getW(i) > -1) { lights++; assert.ok(Math.abs(move.getX(i) - .27) < .001 && Math.abs(move.getZ(i) + .15) < .001, `${name}: the light on the street leans ${move.getX(i)} ${move.getZ(i)}`); }
    if (light) assert.ok(lights > 0, `${name}: no light`);
    for (let i = 1; i <= 50; i++) { fx.frame(DT); for (let k = 0; k < g.instanceCount; k++) { seen++; if (to.getY(k) < HILL(to.getX(k), to.getZ(k)) - .5 * FEET) deep++; } }
    assert.ok(seen > 300 && deep < seen * .03, `${name}: ${deep} of ${seen} sparks under the street`); fx.dispose();
  }
});
test('the small arcs on a person who changes are threads of light with kinks, as fine as a spark, and never a bar', () => {
  const fx = createEffects(new T.Scene(), dice(5), { ground: () => 0 }), at = new T.Vector3(4, 1.2, 2), r = { id: 1, x: 4, y: 0, z: 2, heading: .7, drop: 0, lost: 0, t: TUNE.turn / 2 };
  const bars = fx.group.getObjectByName('uprising:beams').geometry, lines = fx.group.getObjectByName('uprising:sparks').geometry, { from, to, tint } = lines.attributes; let arcs = 0, frames = 0;
  for (let i = 0; i < 300; i++) {
    fx.changing(r, at, 1); fx.frame(DT);
    assert.equal(bars.instanceCount, 0, 'light as thick as a bolt on a person who changes'); let kinks = 0, before = arcs;
    for (let k = 0; k < lines.instanceCount; k++) {
      if (tint.getZ(k) < tint.getX(k)) { kinks = 0; continue; } // (a spark is orange, an arc is blue)
      assert.ok(from.getW(k) <= .0047, `an arc ${from.getW(k)} m thick`);
      const on = kinks && Math.hypot(from.getX(k) - to.getX(k - 1), from.getY(k) - to.getY(k - 1), from.getZ(k) - to.getZ(k - 1)) < 1e-5; kinks = on ? kinks + 1 : 1; if (kinks === 4) arcs++;
    }
    if (arcs > before) frames++;
  }
  assert.ok(arcs > 60 && arcs < 200, `${arcs} arcs of four kinks in 5 seconds`); assert.ok(frames > 60); for (let i = 0; i < 5; i++) fx.frame(DT);
  for (let k = 0; k < lines.instanceCount; k++) assert.ok(tint.getZ(k) < tint.getX(k), 'an arc stands on in the air'); fx.dispose();
});
test('the green light under a robot\'s bolt lies on the street, whichever way it flies', () => {
  // (the street of these tests climbs .27 to the east and .15 to the north; the last bolt flies level across it)
  for (const [vx, vz] of [[20, 0], [-14, 9], [0, 0], [9, 16.2]]) {
    const fx = createEffects(new T.Scene(), dice(5), { ground: HILL }), rise = .27 * vx - .15 * vz, b = { id: 1, x: 4, y: HILL(4, 2) + 1.25, z: 2, vx, vy: rise, vz, t: 1 }; for (let i = 0; i < 40; i++) fx.bolts([b], 0);
    const { move, form, born } = fx.group.getObjectByName('uprising:fire').geometry.attributes; let n = 0;
    for (let i = 0; i < form.count; i++) if (Math.abs(form.getZ(i) - 6) < .01 && born.getW(i) > -1) { n++; assert.ok(Math.abs(move.getX(i) - .27) < .001 && Math.abs(move.getZ(i) + .15) < .001, `${move.getX(i)} ${move.getZ(i)}`); }
    assert.ok(n > 3, `${n} lights`); fx.dispose();
  }
});
test('the green light lies on the street from the robot\'s arm to the car: the bolt sinks on its way, the light does not', () => {
  for (const [ground, up] of [[HILL, 1.36], [HILL, 1.15], [HILL, .75], [() => 0, 1.36], [() => 0, .9], [() => 0, .6]]) {
    const fx = createEffects(new T.Scene(), dice(5), { ground }), b = { id: 1, x: 4, y: 0, z: 2, vx: 16, vy: 0, vz: -9, t: 1 };
    const { form, born } = fx.group.getObjectByName('uprising:fire').geometry.attributes; let n = 0;
    for (let i = 0; i < 40; i++) { b.x += b.vx * DT; b.z += b.vz * DT; b.y = ground(b.x, b.z) + up; fx.bolts([b], 0); }
    for (let i = 0; i < form.count; i++) if (Math.abs(form.getZ(i) - 6) < .01 && born.getW(i) > -1) { const over = born.getY(i) - ground(born.getX(i), born.getZ(i)); n++; assert.ok(over > .005 && over < .08, `a bolt ${up} m up: its light is ${over.toFixed(2)} m over the street`); }
    assert.ok(n > 3, `${n} lights`); fx.dispose();
  }
});
test('where a steep street meets a level one, the green light turns with the street: never under it, never over it', () => {
  // (level, then a quarter up or down from 9 m on; and the other way round)
  for (const [ground, name] of [[(x) => Math.max(0, x - 9) * .25, 'up'], [(x) => Math.max(0, x - 9) * -.25, 'down'], [(x) => Math.min(0, x - 9) * .25, 'up to the level'], [(x) => Math.min(0, x - 9) * -.25, 'down to the level']]) {
    const fx = createEffects(new T.Scene(), dice(5), { ground }), b = { id: 1, x: 0, y: 0, z: 2, vx: 18, vy: 0, vz: 0, t: 1 };
    const { move, form, born } = fx.group.getObjectByName('uprising:fire').geometry.attributes; let n = 0;
    for (let i = 0; i < 70; i++) { b.x += b.vx * DT; b.y = ground(b.x) + 1.1; fx.bolts([b], 0); }
    for (let i = 0; i < form.count; i++) if (Math.abs(form.getZ(i) - 6) < .01 && born.getW(i) > -1) {
      const x = born.getX(i), over = born.getY(i) - ground(x), lean = (ground(x + .1) - ground(x - .1)) / .2; n++;
      assert.ok(over > .005 && over < .08, `${name}: ${x.toFixed(1)} m on, its light is ${over.toFixed(2)} m over the street`);
      if (Math.abs(x - 9) > 3) assert.ok(Math.abs(move.getX(i) - lean) < .03, `${name}: ${x.toFixed(1)} m on, it leans ${move.getX(i).toFixed(2)}, the street ${lean.toFixed(2)}`);
    }
    assert.ok(n > 8, `${n} lights`); fx.dispose();
  }
});
test('a bolt\'s light asks for the street again every few meters, not in each frame', () => {
  let asked = 0; const fx = createEffects(new T.Scene(), dice(5), { ground: (x, z) => { asked++; return HILL(x, z); } }), b = { id: 1, x: 0, y: HILL(0, 2) + 1.25, z: 2, vx: 20, vy: 5.4, vz: 0, t: 1 };
  for (let i = 0; i < 90; i++) { b.x += b.vx * DT; b.y = HILL(b.x, 2) + 1.25; fx.bolts([b], 0); }
  assert.ok(asked > 8 && asked <= 8 * 9, `${asked} looks at the street in 30 m`); fx.dispose();
});
test('scrap that lies about where a robot will stand lies on the street too', () => {
  const fx = createEffects(new T.Scene(), dice(9), { ground: HILL }); fx.scrap({ id: 1, x: 4, y: HILL(4, 2), z: 2, heading: 0, drop: 0, lost: 0 });
  const all = fx.info().scrap; assert.equal(all.length, 18);
  for (const p of all) { const over = p.y - HILL(p.x, p.z); assert.ok(over > 0 && over < .25, `${over} m over the street`); }
  fx.dispose();
});
