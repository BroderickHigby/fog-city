// node --test waterfront/air-perf/two-sides.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSidesGate, SIDES_WAIT_MS } from './two-sides.mjs';

function rig() {
  const drawn = new Set(), linked = new Set(), programs = new Map();
  let time = 0, left = Infinity;
  const gate = createSidesGate({ programsOf: (m) => programs.get(m) ?? [], isDrawn: (p) => drawn.has(p), ready: (p) => linked.has(p),
    may: () => left-- > 0, first: (p) => drawn.add(p), now: () => time });
  return { gate, drawn, linked, programs, wait: (ms) => { time += ms; }, allow: (n) => { left = n; } };
}
const glass = { transparent: true, forceSinglePass: false };

test('a two-sided see-through thing waits until the programs of both sides are linked', () => {
  const r = rig();
  r.programs.set(glass, ['back', 'front']); r.linked.add('front');
  assert.equal(r.gate.lets(glass), false);
  assert.ok(!r.drawn.has('back'));
  r.linked.add('back');
  assert.equal(r.gate.lets(glass), true);
  assert.deepEqual([...r.drawn].sort(), ['back', 'front']);
});

test('its programs go out one by one when the pace allows only one', () => {
  const r = rig();
  r.programs.set(glass, ['back', 'front']); r.linked.add('front').add('back');
  r.allow(1); assert.equal(r.gate.lets(glass), false); assert.equal(r.drawn.size, 1);
  r.allow(1); assert.equal(r.gate.lets(glass), true); assert.equal(r.drawn.size, 2);
});

test('it is not left out for ever, and other materials pass at once', () => {
  const r = rig();
  r.programs.set(glass, ['back']);
  assert.equal(r.gate.lets(glass), false);
  r.wait(SIDES_WAIT_MS);
  assert.equal(r.gate.lets(glass), true);
  const wall = { transparent: false, forceSinglePass: false }; r.programs.set(wall, ['wall']);
  assert.equal(r.gate.lets(wall), true);
  assert.ok(!r.drawn.has('wall'));
});
