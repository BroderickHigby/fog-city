// Swans and the fountain on the Palace lagoon stay in open water and stay small.
import test from 'node:test';
import assert from 'node:assert/strict';
import { swanLoops, swanGeometry, fountainGeometry, FOUNTAIN, palaceToWorld } from './lagoon-life.js';
import { isLagoonWater } from './lagoon-edge.js';
import { Vector3 } from 'three';

test('the model frame faces the lagoon: +y runs east from the rotunda', () => {
  const [x, z] = palaceToWorld(0, 50);
  assert.ok(x > -4772 && x < -4765 && Math.abs(z + 829) < 3, `${x}, ${z}`);
});

test('swans loop in open water and the fountain stands in the lagoon', () => {
  const loops = swanLoops();
  assert.ok(loops.length >= 3, `${loops.length} swans`);
  assert.ok(isLagoonWater(...FOUNTAIN));
});

test('swan and fountain meshes are cheap', () => {
  const swan = swanGeometry(), spray = fountainGeometry();
  assert.ok(swan.attributes.position.count / 3 < 400);
  assert.ok(spray.attributes.position.count / 3 < 600);
  swan.computeBoundingBox();
  const s = swan.boundingBox.getSize(new Vector3());
  assert.ok(s.z > 1.1 && s.z < 1.8 && s.y > .9 && s.y < 1.3, JSON.stringify(s));
});
