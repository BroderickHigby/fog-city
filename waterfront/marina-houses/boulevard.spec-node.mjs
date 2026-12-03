// Marina Boulevard pass (marina-blvd-2, 2026-11-30): mown grass on Marina Green, hero footings, tile copings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as T from 'three';
import { restoreMarinaHouseTiles } from './parcels.mjs';
import { createMarinaHouses } from './index.js';
import { BOULEVARD } from './boulevard-options.mjs';
import { MOWN } from '../landscape/turf.mjs';

const surfaces = JSON.parse(readFileSync(new URL('../landscape/surfaces.json', import.meta.url)));
const directory = new URL('../../public/tiles/sf/', import.meta.url);
const tiles = restoreMarinaHouseTiles(readdirSync(directory).filter(file => /^t-(7|8|9|10)_-[23]\.collider\.json$/.test(file))
  .map(file => JSON.parse(readFileSync(new URL(file, directory)))));

test('Marina Green turf has mown blades of a true lawn height; the shared default and other sites are unchanged', () => {
  const marina = surfaces.find(site => site.id === 'marina');
  const meadows = marina.areas.filter(area => area.kind === 'meadow');
  assert.ok(meadows.length >= 3);
  for (const area of meadows) assert.ok(area.grass[0] >= .03 && area.grass[1] <= .1, JSON.stringify(area.grass));
  assert.deepEqual([...MOWN], [0.08, 0.2]);
  const west = surfaces.find(site => site.id === 'west');
  assert.equal(west.areas.filter(area => Array.isArray(area.grass)).length, 1);
});

test('each hero house keeps a footing of its own, hidden until its GLB shows', () => {
  const scene = new T.Scene(), houses = createMarinaHouses(scene, { tiles });
  const footings = [];
  scene.traverse(o => { if (/^Marina hero footing hero-\d+$/.test(o.name)) footings.push(o); });
  assert.equal(footings.length, 3);
  for (const footing of footings) {
    assert.equal(footing.visible, false);
    let triangles = 0;
    footing.traverse(m => { if (m.isMesh) triangles += m.geometry.index ? m.geometry.index.count / 3 : m.geometry.attributes.position.count / 3; });
    assert.ok(triangles >= 8 && triangles < 200, footing.name + ' ' + triangles);
  }
  houses.update({ x: -4450, z: -1110 });
  assert.ok(footings.every(f => f.visible === false), 'no GLB loads in Node, so the shell (with its footing) stands in');
  houses.dispose();
});

test('the boulevard switches are frozen and default to the Mediterranean row', () => {
  assert.ok(Object.isFrozen(BOULEVARD));
  assert.equal(BOULEVARD.tileCoping, true);
  assert.equal(BOULEVARD.hipBack, false);
  assert.equal(BOULEVARD.hedges, true);
  assert.equal(BOULEVARD.aprons[685], .41);
  assert.ok(BOULEVARD.coping.rise >= .75 && BOULEVARD.coping.rise - BOULEVARD.coping.drop <= -.05, 'the pent top stays under the parapet cap');
  assert.ok(!BOULEVARD.copingStyles.includes('moderne') && !BOULEVARD.copingStyles.includes('ribbon'));
});
