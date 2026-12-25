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

test('two one-way carriageways side by side have one double yellow line between them, in the middle', () => {
  const side = (id, z, points) => ({ id, kind: 'arterial', name: 'Wide St', widthM: 14.7, lanes: 3, oneway: true, points });
  const city = (gap) => ({ edges: [side('a', 0, [[0, gap], [110, gap]]), side('b', 0, [[110, 0], [0, 0]])] });
  const yellow = (gap) => {
    const scene = new T.Scene(), out = [];
    createNeighborhoodMarkings(scene, { streets: [] }, city(gap), () => 0)({ x: 50, z: 5 });
    const g = scene.children[0].geometry, p = g.getAttribute('position'), c = g.getAttribute('color');
    for (let i = 0; i < p.count; i += 4) if (c.getZ(i) < c.getX(i) * 0.5) out.push((p.getZ(i) + p.getZ(i + 1)) / 2);
    return out;
  };
  const lines = yellow(13);
  assert.ok(lines.length > 30);
  for (const z of lines) assert.ok(Math.abs(Math.abs(z - 6.5) - 0.16) < 0.01, `a line at ${z}`);
  assert.equal(yellow(22).length, 0, 'an island lies between them');
});

test('Valencia Street has its yellow line although the map calls it residential; a quiet street has none', () => {
  const lines = (name) => {
    const scene = new T.Scene();
    createNeighborhoodMarkings(scene, { streets: [] }, { edges: [{ ...roads.edges[0], kind: 'residential', name }] }, () => 0)({ x: 0, z: 50 });
    return scene.children.length;
  };
  assert.equal(lines('Valencia St'), 1);
  assert.equal(lines('Liberty St'), 0);
});
