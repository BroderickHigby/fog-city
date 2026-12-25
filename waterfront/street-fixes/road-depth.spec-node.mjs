// node --test waterfront/street-fixes/road-depth.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRoadDepth } from './road-depth.mjs';
import { loadCity } from '../../scripts/qa/waterfront/route-audit/city-lanes.mjs';

test('metres inside the nearest curb line', () => {
  const street = (points, more = {}) => ({ widthM: 10, kind: 'residential', points, ...more });
  const depth = createRoadDepth({ edges: [street([[0, 0], [100, 0]]), street([[100, 0], [100, 90]]), street([[0, 50], [90, 50]], { pedestrian: true })] });
  assert.equal(depth(50, 0), 5);
  assert.equal(depth(50, 4), 1);
  assert.equal(depth(50, -7), -2);
  assert.equal(depth(50, 50), -6, 'a footpath is no street');
  assert.equal(depth(3000, 3000), -6);
  assert.ok(depth(102, -2) > 2, 'the corner between two streets is street too');
});

test('no tree of the Palace of Fine Arts stands in a street', () => {
  // (2026-12-25: one stood in the middle of Lyon Street and one at its curb)
  const site = JSON.parse(readFileSync(new URL('../palace/site.json', import.meta.url), 'utf8')), depth = createRoadDepth(loadCity().roads, { box: site.bounds });
  const inStreet = site.trees.filter(([x, z]) => depth(x, z) > -0.8);
  assert.deepEqual(inStreet.map(([x, z]) => [x, z]), [[-4798.38, -963.38], [-4804.38, -957.88]]);
  const grove = readFileSync(new URL('../palace/grove.js', import.meta.url), 'utf8');
  assert.match(grove, /of plantedTrees\(\[\.\.\.site\.trees,\.\.\.tall\],roadDepth\)/);
});
