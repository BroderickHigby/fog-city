import assert from 'node:assert/strict';
import test from 'node:test';
import { loopState } from '../loops/state.mjs';
import { hideEncounters } from './index.js';

const driving = { mode: 'driver', car: { speed: 10 } };
test('only the occupied leg excludes encounters during a fare', () => {
  const hidden = (phase) => hideEncounters(loopState({ ...driving, fare: { phase } }), false);
  assert.deepEqual(['idle', 'pickup', 'drop', 'idle'].map(hidden), [false, false, true, false]);
});

test('a race, run or mission excludes encounters, including before the mission class arrives', () => {
  for (const flags of [{ racing: true }, { run: { id: 'drift' } }, { mission: true }]) {
    assert.equal(hideEncounters(loopState(driving, flags), false), true);
  }
  assert.equal(hideEncounters(loopState(driving), true), true);
});

test('boarding clears the separate puff mesh and old confetti cannot resume after drop-off', async () => {
  const { createPuffs } = await import('../wild/puffs.js');
  const meshes = [];
  const puffs = createPuffs({ add: (mesh) => meshes.push(mesh) }, 3);
  puffs.clear();
  assert.equal(meshes.length, 0);
  for (const life of [0.5, 2.4]) puffs.add(0, 0, 0, { life });
  puffs.frame(0.1);
  const [mesh] = meshes;
  assert.equal(mesh.visible, true);
  assert.equal(puffs.info().live, 2);
  puffs.clear();
  assert.equal(mesh.visible, false);
  assert.equal(puffs.info().live, 0);
  puffs.frame(0.01);
  assert.equal(mesh.visible, false);
  puffs.add(1, 1, 1);
  puffs.frame(0.1);
  assert.equal(mesh.visible, true);
  assert.equal(puffs.info().live, 1);
  assert.equal(mesh.geometry.attributes.puff.getY(1), 0);
  mesh.geometry.dispose();
  mesh.material.dispose();
});
