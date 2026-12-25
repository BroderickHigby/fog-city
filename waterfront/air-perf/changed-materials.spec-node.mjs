import assert from 'node:assert/strict';
import test from 'node:test';
import { createChanges, CHANGE_WAIT_MS } from './changed-materials.mjs';

function rig() {
  const records = new Map(), drawn = new Set(['old']), linked = new Set(), r = { t: 0, slots: 9, builds: 0, linked, drawn };
  r.props = (m) => { if (!records.has(m)) records.set(m, {}); return records.get(m); };
  r.gate = createChanges({ props: r.props, compile: (o, m) => { r.builds++; return (r.props(m).currentProgram = 'v' + m.version); }, ready: (p) => linked.has(p), may: () => r.slots-- > 0,
    first: (p) => drawn.add(p), isDrawn: (p) => drawn.has(p), now: () => r.t });
  r.thing = (more = {}) => { const material = { version: 1, transparent: false, ...more }; Object.assign(r.props(material), { currentProgram: 'old', __version: 1 }); return { material }; };
  /** A draw as three does it: the program it uses, and whether it had to build one in the middle of the frame. */
  r.draw = (o) => { r.gate.before(o, o.material); const p = r.props(o.material); const stop = p.__version !== o.material.version; if (stop) { p.__version = o.material.version; p.currentProgram = 'v' + o.material.version; } return stop ? 'stop' : p.currentProgram; };
  return r;
}

test('a changed material draws with its old program until the new one is linked, and never builds in a draw', () => {
  const r = rig(), o = r.thing();
  assert.equal(r.draw(o), 'old');
  o.material.version = 2;
  assert.equal(r.draw(o), 'old');
  r.gate.frame();
  assert.equal(r.draw(o), 'old', 'not linked');
  r.linked.add('v2'); r.slots = 0;
  assert.equal(r.draw(o), 'old', 'the pace says no');
  r.slots = 1;
  assert.equal(r.draw(o), 'v2');
  assert.equal(r.draw(o), 'v2');
  assert.equal(r.builds, 1);
});

test('a second change on the way counts, not the first', () => {
  const r = rig(), o = r.thing();
  o.material.version = 2; r.draw(o); r.gate.frame();
  o.material.version = 3; r.linked.add('v2').add('v3');
  assert.equal(r.draw(o), 'old');
  r.gate.frame();
  assert.equal(r.draw(o), 'v3');
});

test('no change waits for ever, and the two passes of a see-through material go through', () => {
  const r = rig(), o = r.thing(), glass = r.thing({ transparent: true, forceSinglePass: false });
  o.material.version = 2; r.draw(o); r.gate.frame();
  r.t = CHANGE_WAIT_MS;
  r.draw(o);
  assert.equal(r.draw(o) === 'old', false);
  glass.material.version = 2;
  assert.equal(r.draw(glass), 'stop');
});

test('while the new program is not ready, the record is the old one: other lights in it would make the next draw take the new program', () => {
  const records = new Map(), drawn = new Set(['old']), linked = new Set(), material = { version: 1, transparent: false }, o = { material };
  const props = (m) => { if (!records.has(m)) records.set(m, {}); return records.get(m); };
  Object.assign(props(material), { currentProgram: 'old', __version: 1, lightsStateVersion: 7, uniforms: 'old uniforms', uniformsList: ['old'] });
  const gate = createChanges({ props, ready: (p) => linked.has(p), may: () => true, first: (p) => drawn.add(p), isDrawn: (p) => drawn.has(p), now: () => 0,
    compile: (_, m) => { Object.assign(props(m), { currentProgram: 'new', lightsStateVersion: 1, uniforms: 'new uniforms', uniformsList: null }); return 'new'; } });
  material.version = 2; gate.before(o, material); gate.frame();
  assert.deepEqual(props(material), { currentProgram: 'old', __version: 2, lightsStateVersion: 7, uniforms: 'old uniforms', uniformsList: ['old'] });
  linked.add('new'); gate.before(o, material);
  assert.deepEqual(props(material), { currentProgram: 'new', __version: 2, lightsStateVersion: 1, uniforms: 'new uniforms', uniformsList: null });
});
