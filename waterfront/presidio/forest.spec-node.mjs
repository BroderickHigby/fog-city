// Run: node --test waterfront/presidio/forest.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { createLeftOut } from '../air-perf/look-around.js';
import { phase } from '../air-perf/ready.js';
import { createPresidioForest } from './forest.js';
import { forestProps, forestTrees, hasForest } from './forest.mjs';
import { roadHalfWidth } from '../../src/render/roads.ts';

test('the forest stands inside the Presidio, off Crissy Field, and its records match the drawn trees', () => {
  const trees = forestTrees();
  assert.ok(trees.length > 5000 && trees.length < 9000);
  assert.equal(forestProps().length, trees.length);
  assert.equal(new Set(forestProps().map((t) => t[0])).size, trees.length);
  for (const t of trees) {
    assert.ok(t.x > -8200 && t.x < -4550 && t.z > -1750 && t.z < 1000);
    assert.ok(!(t.x > -6350 && t.x < -4800 && t.z < -880), 'Crissy Field stays open');
    assert.ok(t.height >= 10 && t.height <= 40);
  }
});

test('no trunk stands in a road', () => {
  const roads = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url), 'utf8'));
  const near = ([x, z]) => x > -7700 && x < -4500 && z > -1800 && z < 1100, cells = new Map();
  for (const t of forestTrees()) { const k = Math.floor(t.x / 50) + ',' + Math.floor(t.z / 50); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t); }
  let checked = 0;
  for (const e of roads.edges) {
    if (e.pedestrian || e.tunnel || !e.points.some(near)) continue;
    const half = roadHalfWidth(e) + 1;
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 4) || 1;
      for (let k = 0; k <= n; k++) {
        const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n, cx = Math.floor(x / 50), cz = Math.floor(z / 50);
        for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) for (const t of cells.get((cx + p) + ',' + (cz + q)) ?? []) { checked++; assert.ok(Math.hypot(t.x - x, t.z - z) > half, `${e.id} at ${t.x}, ${t.z}`); }
      }
    }
  }
  assert.ok(checked > 1000);
});

test('the forest draws its far crowns at once, near the Presidio only', () => {
  const scene = new T.Group(), forest = createPresidioForest(scene, () => 0), errors = console.warn;
  console.warn = () => {}; // (no models in Node)
  try {
    forest.update(new T.Vector3(-5500, 2, -925));
    assert.equal(forest.group.visible, true);
    assert.ok(forest.info().levels.reduce((a, b) => a + b) > 5000);
    const times = []; for (let i = 0; i < 30; i++) { const t = performance.now(); forest.update(new T.Vector3(-5500 - i * 10, 2, -925)); times.push(performance.now() - t); }
    console.log('sort ms', times.sort((a, b) => a - b)[15].toFixed(2));
    forest.update(new T.Vector3(3000, 2, 0));
    assert.equal(forest.group.visible, false);
  } finally { console.warn = errors; }
});

test('each tree keeps a form that is on the screen while its better models come', async (t) => {
  await new Promise((r) => setTimeout(r)); // (the test before asked for models that Node has not: that ends first)
  const before = { leftOut: phase.leftOut, fetch: globalThis.fetch, load: T.TextureLoader.prototype.load };
  t.after(() => { phase.leftOut = before.leftOut; globalThis.fetch = before.fetch; T.TextureLoader.prototype.load = before.load; });
  phase.leftOut = createLeftOut();
  globalThis.fetch = async (url) => new Response(readFileSync(new URL('../../public/models/' + String(url).split('/models/')[1], import.meta.url)));
  T.TextureLoader.prototype.load = () => new T.Texture();
  const scene = new T.Scene(), forest = createPresidioForest(scene, () => 0), eye = new T.Vector3(-5500, 2, -925);
  let n = 0;
  /** One picture. `late`: which of the forest's meshes it could not draw. Returns how many trees within 1,250 m have a model on the screen, and how many a far crown. */
  const picture = (late = () => false) => {
    eye.x += 9 * (n++ % 2 ? -1 : 1); // (he goes to and fro: the trees are sorted again)
    forest.update(eye);
    let models = 0, crowns = 0;
    forest.group.traverse((o) => {
      if (!o.isInstancedMesh || !o.visible || !o.count) return;
      phase.leftOut.asked(o);
      if (late(o.name)) phase.leftOut.add(o);
      else if (/far trees/.test(o.name)) crowns = Math.max(crowns, o.geometry.type === 'CylinderGeometry' ? o.count : 0); // (one trunk a tree)
      else if (/level \d$/.test(o.name)) models += o.count / 2; // (bark and leaves)
    });
    phase.leftOut.picture();
    return [models, crowns];
  };
  const all = picture()[1];
  assert.ok(all > 1000);
  for (let i = 0; i < 400 && !forest.info().loaded; i++) await new Promise((r) => setTimeout(r, 25));
  assert.ok(forest.info().loaded);
  const isModel = (name) => /level \d$/.test(name), same = (count) => Math.abs(count - all) < all / 50;
  for (let i = 0; i < 3; i++) { const [models, crowns] = picture(isModel); assert.equal(models, 0); assert.ok(same(crowns), `${crowns} of ${all} trees`); }
  // (all but the lightest models are there: the trees next to the player keep the lighter one)
  for (let i = 0; i < 3; i++) { const [models, crowns] = picture((name) => /level 2$/.test(name)); assert.ok(models + crowns >= all * .98); }
  picture(); picture(); picture();
  const [models, crowns] = picture();
  assert.ok(models > 50 && crowns > 100 && same(models + crowns), `${models} models and ${crowns} crowns of ${all}`); // (each tree once)
});

test('a phone at Low has no forest, neither drawn nor solid', () => {
  assert.equal(hasForest('?quality=low'), false);
  assert.equal(hasForest('?quality=high'), true);
  assert.equal(hasForest(''), true);
});

test('from Lincoln Boulevard the trees leave both bridge towers in view', async () => {
  const { viewEyes, hidesTower } = await import('./make-forest.mjs');
  const { edges } = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url), 'utf8'));
  // (flat ground at the height of the road there: enough to find a tree that stands in the way)
  const eyes = viewEyes(edges, () => 20);
  assert.ok(eyes.length >= 10);
  const hiding = forestTrees().filter((t) => hidesTower(eyes, t.x, t.z, 20 + t.height, 2));
  assert.ok(hiding.length <= 3, `${hiding.length} trees in front of a tower`);
});
