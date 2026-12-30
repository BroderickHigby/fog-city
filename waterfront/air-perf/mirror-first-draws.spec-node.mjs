import assert from 'node:assert/strict';
import test from 'node:test';
import { createMirrorGate, MIRROR_COMPILES, MIRROR_WAIT_MS } from './mirror-first-draws.mjs';

const thing = (n) => ({ id: n, geometry: { attributes: {} } }), stuff = () => ({ version: 0, side: 0, alphaTest: 0 });
function rig({ slots = Infinity, made = (o) => ({ of: o.id }) } = {}) {
  const drawn = new Set(), linked = new Set(), log = [], r = { t: 0, slots, drawn, linked, log };
  r.gate = createMirrorGate({ compile: (o, target) => { log.push(['compile', o.id, target]); return made(o); }, ready: (p) => linked.has(p.of), may: () => r.slots-- > 0,
    first: (p) => { log.push(['first', p.of]); drawn.add(p); }, isDrawn: (p) => drawn.has(p), now: () => r.t });
  return r;
}

test('an object stays out of the mirror until its program is linked and the pace allows a first draw', () => {
  const r = rig({ slots: 0 }), a = thing('a'), m = stuff();
  assert.equal(r.gate.lets(a, m, 'lake'), false);
  r.gate.frame();
  assert.deepEqual(r.log, [['compile', 'a', 'lake']]);
  assert.equal(r.gate.lets(a, m, 'lake'), false, 'not linked');
  r.linked.add('a');
  assert.equal(r.gate.lets(a, m, 'lake'), false, 'the pace says no');
  r.slots = 1;
  assert.equal(r.gate.lets(a, m, 'lake'), true);
  assert.equal(r.gate.lets(a, m, 'lake'), true, 'known from now on, with no slot left');
  assert.equal(r.log.filter(([k]) => k === 'first').length, 1);
});

test('nine new objects are never made or drawn first in one frame', () => {
  const r = rig(), all = Array.from({ length: 9 }, (_, i) => [thing(i), stuff()]);
  for (let f = 0; f < 12; f++) {
    r.slots = 1; const before = r.log.length;
    for (const [o, m] of all) { r.linked.add(o.id); r.gate.lets(o, m, 't'); }
    r.gate.frame();
    const now = r.log.slice(before);
    assert.ok(now.filter(([k]) => k === 'first').length <= 1);
    assert.ok(now.filter(([k]) => k === 'compile').length <= MIRROR_COMPILES);
  }
  assert.equal(r.log.filter(([k]) => k === 'first').length, 9);
});

test('what a mirror drew before the drive does not wait, a changed material does, and no wait is for ever', () => {
  const r = rig({ made: () => undefined }), a = thing('a'), m = stuff();
  r.gate.drew(a, m);
  assert.equal(r.gate.lets(a, m, 't'), true);
  m.version++;
  assert.equal(r.gate.lets(a, m, 't'), false);
  r.gate.frame();
  assert.equal(r.gate.lets(a, m, 't'), false, 'no program for the screen yet: asked again');
  r.t = MIRROR_WAIT_MS;
  assert.equal(r.gate.lets(a, m, 't'), true);
});

test('the version bumps for two transparent sides do not restart the mirror wait every frame', () => {
  const r = rig(), o = thing('glass'), m = { ...stuff(), transparent: true, forceSinglePass: false };
  r.linked.add('glass');
  const draw = side => { m.side = side; m.version++; return r.gate.lets(o, m, 'water'); };
  assert.deepEqual([draw(1), draw(0)], [false, false]);
  r.gate.frame();
  assert.deepEqual([draw(1), draw(0)], [true, true]);
});
