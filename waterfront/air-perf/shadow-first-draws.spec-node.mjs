import test from 'node:test';
import assert from 'node:assert/strict';
import { createShadowGate, SHADOW_WAIT_MS } from './shadow-first-draws.mjs';

const caster = (more = {}) => ({ geometry: { attributes: { position: {} } }, ...more });
function world() {
  const w = { programs: 0, behind: false, t: 0, noted: 0, made: new Set(), drawn: 0 };
  w.gate = createShadowGate({ programs: () => w.programs, behind: () => w.behind, note: () => w.noted++, now: () => w.t });
  // (three makes one program for each key, whatever the material)
  w.draw = (o, m, key) => {
    const go = () => { w.drawn++; if (!w.made.has(key)) { w.made.add(key); w.programs++; } };
    if (w.gate.knows(o, m)) { go(); return true; }
    return w.gate.draw(o, m, go);
  };
  return w;
}

test('twenty new shadow programs come one a frame, and each caster is drawn in the end', () => {
  const w = world(), list = Array.from({ length: 20 }, (_, i) => [caster(), { side: 0 }, i]);
  for (let f = 1; f <= 20; f++) {
    const before = w.programs;
    for (const [o, m, key] of list) w.draw(o, m, key);
    assert.ok(w.programs - before <= 1, `frame ${f}`);
    w.gate.frame();
  }
  assert.equal(w.programs, 20); assert.equal(w.noted, 20);
  w.drawn = 0;
  for (const [o, m, key] of list) assert.ok(w.draw(o, m, key));
  assert.equal(w.drawn, 20);
});

test('materials that share a program do not wait for each other', () => {
  const w = world();
  w.draw(caster(), { side: 0 }, 'a'); w.gate.frame();
  for (let i = 0; i < 50; i++) assert.ok(w.draw(caster(), { side: 0 }, 'a'));
});

test('one material asks again for another kind of caster', () => {
  const w = world(), m = { side: 0 };
  assert.ok(w.draw(caster(), m, 'plain'));
  assert.equal(w.draw(caster({ isInstancedMesh: true }), m, 'instanced'), false);
  assert.ok(w.draw(caster(), m, 'plain'));
  w.gate.frame();
  assert.ok(w.draw(caster({ isInstancedMesh: true }), m, 'instanced'));
});

test('while the graphics process is behind nothing new goes out, but no caster waits for ever', () => {
  const w = world(), m = { side: 0 };
  w.behind = true;
  assert.equal(w.draw(caster(), m, 'a'), false);
  w.t = SHADOW_WAIT_MS - 1; w.gate.frame();
  assert.equal(w.draw(caster(), m, 'a'), false);
  w.t = SHADOW_WAIT_MS; w.gate.frame();
  assert.ok(w.draw(caster(), m, 'a'));
});

test('after a long stop all are over the limit together, and still one goes out in a frame', () => {
  const w = world(), list = Array.from({ length: 13 }, (_, i) => [caster(), { side: 0 }, i]);
  w.behind = true;
  for (const [o, m, key] of list) w.draw(o, m, key);
  w.t = SHADOW_WAIT_MS + 1;
  for (let f = 1; f <= 13; f++) {
    w.gate.frame();
    for (const [o, m, key] of list) w.draw(o, m, key);
    assert.equal(w.programs, f);
  }
});
