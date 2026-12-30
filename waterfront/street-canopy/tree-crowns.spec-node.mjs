// The files of the street trees: the light models first, the full ones join them, and where the trees stand says when a file goes.
// Run: node --test waterfront/street-canopy/tree-crowns.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { TREE_MODELS, installStreetCrowns, nearestTrees } from './tree-crowns.js';
import { toldPlace } from '../load-time/used-at.mjs';
import { distanceTo, makeClassifier } from '../load-time/policy.mjs';
import { createNearFirst } from '../load-time/near-first.mjs';
import { wearsCopy } from '../load-time/small-pictures.mjs';
import POLICY from '../load-time/policy.json' with { type: 'json' };

T.TextureLoader.prototype.load = () => new T.Texture(); // (this test needs no pictures)
const file = (key) => fs.readFileSync(new URL('../../public/' + key, import.meta.url));
const table = JSON.parse(file('tiles/sf/street-trees.json'));
const settled = () => new Promise((resolve) => setTimeout(resolve, 30));

/** installStreetCrowns with a layer that writes down what it gets, and a line on which the full models wait for `land(name)`. */
function plant({ nearest, broken = [], cards } = {}) {
  const got = [], asked = [], waiting = new Map();
  const layer = {
    setCrowns: (species, set) => got.push({ species, waiting: !!set.waiting, later: !!set.heroesLater, set }),
    setCards: (species, cards) => got.push({ species, cards: cards.length }),
    addHeroes: (species, heroes) => { got.push({ species, heroes: heroes.length }); return true; },
  };
  globalThis.fetch = (url) => {
    const key = url.replace('/root/', '');
    asked.push(key);
    const answer = async () => {
      const bytes = file(key);
      return { ok: !broken.includes(key), status: 404, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
    };
    return /_lod\d\.glb$/.test(key) ? answer() : new Promise((resolve) => waiting.set(key, () => resolve(answer())));
  };
  const done = installStreetCrowns(layer, '/root/', { nearest, cards });
  const land = async (...names) => { for (const name of names) waiting.get(`models/vegetation/${name}.glb`)(); await settled(); };
  return { got, asked, done, land };
}
const all = [...new Set(Object.values(TREE_MODELS).flat())];

test('the light models show without the full ones; those join when they are in', async () => {
  const { got, asked, done, land } = plant();
  await settled();
  assert.equal(new Set(asked).size, asked.length, 'each file once');
  assert.equal(asked.length, 3 * all.length);
  const models = () => got.filter((g) => g.later).map((g) => g.species).sort(), full = () => got.filter((g) => g.heroes).map((g) => g.species).sort();
  // (the magnolia's light model has another trunk: it waits for the full one's)
  assert.deepEqual([models(), full()], [[1, 3, 4], []]);
  await land('magnolia');
  assert.deepEqual([models(), full()], [[0, 1, 3, 4], []]);
  for (const { set, later } of got) if (later) for (const v of set.variants) assert.ok(v.near && v.far && !v.hero);
  await land('conifer-cypress', 'conifer-pine');
  assert.deepEqual(full(), [1]);
  await land('broadleaf-round', 'broadleaf-spreading', 'broadleaf-upright', 'broadleaf-young');
  assert.deepEqual(full(), [0, 1, 3, 4]);
  assert.equal(await done, true);
});

test('a full model that does not come leaves the light ones; a light one that does not come leaves the first crowns', async () => {
  const warn = console.warn, said = [];
  console.warn = (text) => said.push(text);
  try {
    const one = plant({ broken: ['models/vegetation/conifer-pine.glb'] });
    await settled(); await one.land(...all);
    assert.equal(await one.done, true);
    assert.deepEqual(one.got.filter((g) => g.heroes).map((g) => g.species).sort(), [0, 3, 4]);
    assert.equal(said.length, 1);
    const two = plant({ broken: ['models/vegetation/conifer-pine_lod1.glb'] });
    await settled(); await two.land(...all);
    assert.equal(await two.done, false);
    const conifer = two.got.filter((g) => g.species === 1);
    assert.deepEqual(conifer.map((g) => (g.cards ? 'pictures' : g.waiting ? 'waiting' : g.later ? 'models' : 'shown')), ['waiting', 'pictures', 'shown']);
  } finally { console.warn = warn; }
});

test('each file is told how near its nearest tree stands, and a full model that only trees within its reach show it', async () => {
  const ferry = nearestTrees(table, { x: 82.9, z: 150.2 });
  assert.ok(ferry.broadleaf > 50 && ferry.broadleaf < 100, 'the start: ' + JSON.stringify(ferry));
  assert.ok(ferry.conifer > 460, 'no conifer in the near street');
  const { land, done } = plant({ nearest: Promise.resolve(ferry) });
  await settled(); await land(...all); await done;
  const uses = (name) => toldPlace(`models/vegetation/${name}.glb`).uses;
  assert.deepEqual(uses('broadleaf-round_lod1'), [{ d: ferry.broadleaf, reach: Infinity, light: false }]);
  assert.equal(distanceTo(toldPlace('models/vegetation/conifer-pine_lod2.glb'), null), ferry.conifer);
  assert.ok(uses('broadleaf-round')[0].reach < ferry.broadleaf);
  assert.equal(uses('broadleaf-round')[0].light, true, 'its light model stands there until it comes');
  assert.deepEqual(uses('magnolia'), [{ d: ferry.broadleaf, reach: Infinity, light: false }], 'its trunk is in the light model too');
});

test('a phone has no pictures of whole trees: where the small copies did not come, the start waits for the leaves and the bark of the trees near by, else they stand bare', async () => {
  let copies = false; // (is the file of the small copies in? load-time/index.js)
  const rules = makeClassifier(POLICY), street = createNearFirst({ policy: POLICY, rules, viewer: () => ({ x: 0, z: 0 }), standIn: (key) => copies && wearsCopy(key, { handheld: true }), after() {} });
  const worn = new Set(), { load } = T.TextureLoader.prototype;
  T.TextureLoader.prototype.load = function (url) { worn.add(url.replace('/root/', '')); return load.call(this, url); };
  const first = () => [...worn].filter((key) => street.is(key)).map((key) => key.split('/').pop()).sort();
  try {
    // (a computer: the pictures of whole trees stand there, and small copies of the leaves come with the start)
    plant({ nearest: Promise.resolve({ broadleaf: 20, conifer: 6200 }) });
    await settled();
    assert.ok(worn.has('textures/vegetation/leaf-atlas-broadleaf.webp'));
    assert.deepEqual(first(), []);
    worn.clear();
    plant({ nearest: Promise.resolve({ broadleaf: 20, conifer: 6200 }), cards: false });
    await settled();
    copies = true;
    assert.deepEqual(first(), [], 'its trees wear the copies');
    copies = false;
    const waits = first();
    assert.deepEqual(waits, ['bark-furrow.webp', 'bark-lenticel.webp', 'bark-plane.webp', 'bark-smooth.webp', 'leaf-atlas-broadleaf.webp'], 'no pine stands near');
    const kB = waits.reduce((sum, name) => sum + file('textures/vegetation/' + name).length, 0) / 1000;
    assert.ok(kB < 2000, `${Math.round(kB)} kB more before the photo goes`);
    // (their fine relief comes next, and nobody waits for it)
    const relief = [...worn].filter((key) => key.endsWith('-normal.webp') && !key.includes('conifer') && !/fibrous|plated/.test(key));
    assert.equal(relief.length, 5);
    for (const key of relief) assert.equal(distanceTo(toldPlace(key), null), 20, key);
    // among the pines of the park theirs count as well
    plant({ nearest: Promise.resolve({ broadleaf: 90, conifer: 15 }), cards: false });
    await settled();
    assert.deepEqual(first().filter((name) => !waits.includes(name)), ['bark-fibrous.webp', 'bark-plated.webp', 'leaf-atlas-conifer.webp']);
  } finally { T.TextureLoader.prototype.load = load; }
});
