import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import { buildWorld, meshGroundHeight } from '../../src/sim/world.ts';
import { sightOutlines } from '../../scripts/assets/landmark-sight.mjs';
import { neighborhoodStart } from '../city-dispatch.mjs';
import { openingGrid } from '../sticky/index.js';
import { loadWorld } from '../world.mjs';
import { splitLandmarks } from './landmarks.js';
import { landmarksInView, lineFree, shareInView } from './landmark-sight.mjs';
import OUTLINES from './landmark-sight.json' with { type: 'json' };

const sites = (({ spawn, rest }) => [...spawn, ...rest])(splitLandmarks(JSON.parse(readFileSync(new URL('../../content/landmarks.json', import.meta.url))), { x: 0, z: 0 }));

/** Flat ground at 0 of 400 by 400 m, and houses: [x0, z0, x1, z1, height]. */
function town(houses, height = () => 0) {
  const heights = [];
  for (let k = 0; k <= 40; k++) for (let i = 0; i <= 40; i++) heights.push(height(-200 + i * 10, -200 + k * 10));
  return buildWorld([{ schemaVersion: 1, tileId: 'town', origin: [0, 0], groundY: 0, boundsMin: [-200, 0, -200], boundsMax: [200, 60, 200],
    ground: { x0: -200, z0: -200, cellSizeM: 10, nx: 41, nz: 41, heights },
    buildings: houses.map(([x0, z0, x1, z1, topY], i) => ({ id: 'house-' + i, baseY: 0, topY, footprint: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] })) }]);
}
/** A camera at `eye` that looks to `target`. */
function camera(eye, target) {
  const c = new T.PerspectiveCamera(56, 1.6, .15, 14000);
  c.position.set(...eye); c.lookAt(...target); c.updateMatrixWorld();
  return c;
}

test('a house or a hill hides what stands behind it, and nothing that is higher or in front', () => {
  const eye = [0, 3, 150], row = town([[-40, 40, 40, 60, 20]]);
  assert.equal(lineFree(row, eye, [0, 15, -150]), false, 'through the house');
  assert.equal(lineFree(row, eye, [0, 90, -150]), true, 'over its roof');
  assert.equal(lineFree(row, eye, [0, 5, 80]), true, 'in front of it');
  assert.equal(lineFree(row, eye, [150, 15, -150]), true, 'past its corner');
  assert.equal(lineFree(row, eye, [0, 15, 30], 40), true, 'the house is the landmark itself');
  const hill = town([], (x, z) => Math.max(0, 30 - Math.abs(z) / 2));
  assert.equal(lineFree(hill, eye, [0, 15, -150]), false, 'through the hill');
  assert.equal(lineFree(hill, eye, [0, 80, -150]), true, 'over the hill');
});

test('a landmark counts when it is in the picture, large enough and not hidden', () => {
  const outlines = { tower: { y: 0, r: 10, h: 60, at: [[0, 55, 0], [0, 30, 0]] } };
  const site = { x: 0, z: -150, entry: { id: 'tower', headingDeg: 0 } }, open = town([]);
  const share = shareInView(open, camera([0, 3, 150], [0, 3, 0]), site, outlines);
  assert.ok(share > .005 && share < .05, String(share));
  assert.equal(shareInView(open, camera([0, 3, 150], [0, 3, 300]), site, outlines), 0, 'behind the camera');
  assert.equal(shareInView(open, camera([0, 3, 150], [0, 3, 0]), { ...site, z: -90000 }, outlines), 0, 'too small');
  const half = shareInView(town([[-40, 40, 40, 60, 15]]), camera([0, 3, 150], [0, 3, 0]), site, outlines);
  assert.ok(half > 0 && half < share, 'only its top is seen over the houses');
  assert.equal(shareInView(town([[-40, 40, 40, 60, 60]]), camera([0, 3, 150], [0, 3, 0]), site, outlines), 0, 'behind high houses');
  assert.equal(shareInView(open, camera([0, 3, 150], [0, 3, 0]), { ...site, entry: { id: 'unknown' } }, outlines), 0);
});

test('the starts of the game: which landmarks the first camera sees', async () => {
  const w = await loadWorld(async (url) => {
    const b = readFileSync(new URL('../../public/' + url.slice(url.indexOf('tiles/')), import.meta.url));
    return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), json: async () => JSON.parse(b.toString()) };
  });
  const from = ({ x, z, heading }) => {
    const at = [x - Math.sin(heading) * 7, z + Math.cos(heading) * 7], y = Math.max(...[[x, z], at].map(([px, pz]) => meshGroundHeight(w.world, px, pz)));
    return landmarksInView(w.world, camera([at[0], y + 2.6, at[1]], [x + Math.sin(heading) * 20, y + 1.2, z - Math.cos(heading) * 20]), sites).map((s) => s.entry.id);
  };
  assert.deepEqual(from(openingGrid(w.roads)), ['ferry-building', 'r-evolution', 'coit-tower']);
  assert.deepEqual(from(w.route.at(5245)), ['golden-gate-bridge'], 'Marina Boulevard');
  const street = (id) => { const s = neighborhoodStart(w.roads, id); return from(s.route.at(s.s)); };
  assert.deepEqual(street('mission'), [], 'Valencia Street is between houses');
  assert.deepEqual(street('district-nob-hill'), ['600-montgomery']);
});

test('landmark-sight.json fits the models and the ground', async () => {
  const now = await sightOutlines(), again = 'run: node scripts/assets/landmark-sight.mjs';
  assert.deepEqual(Object.keys(OUTLINES), Object.keys(now), again);
  for (const [id, o] of Object.entries(now)) {
    const was = OUTLINES[id];
    assert.ok(Math.abs(o.y - was.y) <= 5 && ['r', 'h'].every((k) => Math.abs(o[k] - was[k]) <= 3 + o[k] * .1), `${id}: ${again}`);
  }
});
