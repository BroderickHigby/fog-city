// node --test waterfront/golden-gate-set/hill-trees.spec-node.mjs
// Real tree models near the eye on Mount Sutro and Twin Peaks, in place of planting.js's simple shapes.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { hillTrees, hasHillTrees, HILL_EYE, EDGE_M, CLEAR_M } from './hill-trees.mjs';
import { createPlanting, plantingMaterial } from './planting.js';
import { MID_M, CARD_M } from '../golden-gate-park/groves.js';
import { SPECIES } from '../ggp-ground/tree-plan.mjs';
import forest from './sutro-forest.json' with { type: 'json' };

test('every baked tree has a real model at the same place and height', () => {
  const trees = hillTrees(forest), rows = [...forest.gum, ...forest.conifer, ...forest.garden];
  assert.equal(trees.length, rows.length);
  trees.forEach((t, i) => {
    assert.deepEqual([t.x, t.z, t.height], [rows[i][0], rows[i][2], rows[i][3]]);
    assert.ok(SPECIES.includes(t.species) && Number.isInteger(t.seed) && t.seed >= 0);
  });
  const kinds = new Set(trees.map((t) => t.species + (t.species === 'eucalyptus' ? t.seed % 3 : '')));
  assert.equal(kinds.size, 7, [...kinds].join()); // three gums and four others are all used
});

test('no simple tree within 600 feet, and no ring without trees', () => {
  assert.ok(CLEAR_M >= 600 * 0.3048);
  assert.ok(EDGE_M >= CLEAR_M + 40 && EDGE_M <= MID_M && EDGE_M > CARD_M);
});

test('the simple trees and their shadows are cut by the same eye; scrub is not', () => {
  const group = createPlanting({ gum: [[10, 0, 10, 30, 1]], scrub: [[12, 0, 12, 2, 2]] }, { eye: HILL_EYE });
  group.userData.buildAll(2); group.userData.buildAll('scrub');
  const cell = group.children[0], tree = cell.tiers[2];
  const compile = (material, lib) => { const s = { uniforms: {}, vertexShader: THREE.ShaderLib[lib].vertexShader, fragmentShader: THREE.ShaderLib[lib].fragmentShader }; material.onBeforeCompile(s); return s; };
  for (const [m, lib] of [[tree.material, 'standard'], [tree.customDepthMaterial, 'depth']]) {
    const s = compile(m, lib);
    assert.equal(s.uniforms.spEye, HILL_EYE);
    assert.match(s.fragmentShader, /distance\( vSpWorld, spEye\.xyz \) < spEye\.w/);
    assert.match(s.vertexShader, /vSpWorld = /);
  }
  assert.ok('SP_EYE' in tree.material.defines);
  assert.ok(!cell.scrub.customDepthMaterial && !('SP_EYE' in cell.scrub.material.defines));
  assert.ok(!('SP_EYE' in plantingMaterial().defines), 'other forests keep every tree');
});

test('nothing is left out before the models are there, and Low keeps the simple trees', () => {
  assert.equal(HILL_EYE.value.w, 0);
  assert.equal(hasHillTrees(''), true);
  assert.equal(hasHillTrees('?quality=low'), false);
  assert.equal(hasHillTrees('?hillTrees=0'), false);
});
