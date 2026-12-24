import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as T from 'three';
import { createNeighborhoodMarkings } from './markings.js';
import { clipStripes } from './embarcadero/markings.js';

const roads = { edges: [{ id: 'hill', kind: 'collector', name: 'Test St', widthM: 11, lanes: 2, points: [[0, 0], [0, 110]] }] };
const paint = (ground) => {
  const scene = new T.Scene();
  createNeighborhoodMarkings(scene, { streets: [] }, roads, ground)({ x: 0, z: 50 });
  return scene.children[0].geometry;
};

test('stripes follow a road that bends over a hill', () => {
  // A crest like Hyde Street at Chestnut Street: 1 in 5, then nearly level.
  const ground = (x, z) => (z < 55 ? z * 0.2 : 11 + (z - 55) * 0.01);
  const pos = paint(ground).getAttribute('position'), index = paint(ground).getIndex();
  for (let i = 0; i < index.count; i += 6) {
    const a = index.getX(i), c = index.getX(i + 2);
    const z = (pos.getZ(a) + pos.getZ(c)) / 2, y = (pos.getY(a) + pos.getY(c)) / 2, x = (pos.getX(a) + pos.getX(c)) / 2;
    const over = y - ground(x, z);
    assert.ok(over > 0.19 && over < 0.36, `${over.toFixed(3)} m over the ground at ${z.toFixed(1)} m`);
  }
});

test('a flat or evenly sloped road keeps its long pieces, and the clip still reads them', () => {
  const flat = paint(() => 0), slope = paint((x, z) => z * 0.2);
  assert.equal(flat.getIndex().count, slope.getIndex().count);
  assert.equal(flat.getIndex().count % 6, 0);
  assert.equal(clipStripes(flat, []), 0);
});
