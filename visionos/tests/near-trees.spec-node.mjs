// The street trees near the cab, as the web game's foliage layer draws them (visionos/tools/near-trees.mjs,
// capture-scenery.mjs bakeNearTrees): the rule is the game's, the near and close-up trees are its own
// models as its layer bends them, the picks are its layer's own tree for tree (and the Swift kit's
// replay of them, reference-near-trees.json, is fresh), and the pack holds every tree it records in a
// trees node, tree by tree, so the app can leave a near tree's far cards out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { FoliageLayer, FOLIAGE_NEAR_M, FOLIAGE_HERO_M, FOLIAGE_FAR_M, FOLIAGE_LEVEL_HOLD_M, FOLIAGE_NEAR_LIMIT, FOLIAGE_HERO_LIMIT } from '../../src/render/foliage.ts';
import { readTreeGlb, TREE_MODELS } from '../../waterfront/street-canopy/tree-crowns.js';
import { nearTreeRule, pickNearTrees, treePrototype, treeModel, NEAR_TREE_LEVELS, placeOf, matrixOf, paletteOf, nearestColour } from '../tools/near-trees.mjs';
import { NEAR_TREE_BAND_M, SCENERY_DIR, corridorOf, twinned, twoFacedShare } from '../tools/capture-scenery.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { createDriveCore } from '../core/drive-core.mjs';
import { exportNearTreesReference, NEAR_TREES_REFERENCE_FILE } from '../tools/export-reference.mjs';

const dir = SCENERY_DIR('embarcadero');
const manifest = JSON.parse(readFileSync(new URL('scenery.json', dir), 'utf8'));
const record = manifest.nearTrees;
const MODELS = new URL('../../public/models/vegetation/', import.meta.url);

test('the near trees keep the game\'s own rule, and reach every tree the eye on the road can have near', () => {
  assert.deepEqual(nearTreeRule(), {
    nearM: FOLIAGE_NEAR_M, heroM: FOLIAGE_HERO_M, farM: FOLIAGE_FAR_M, holdM: FOLIAGE_LEVEL_HOLD_M,
    nearLimit: FOLIAGE_NEAR_LIMIT, heroLimit: FOLIAGE_HERO_LIMIT, repickM: 12,
  }, 'foliage.ts: 110 m near, 40 m close up, held 8 m, at most 192 and 16, picked again every 12 m');
  assert.deepEqual(record.rule, nearTreeRule(), 'stale: run node visionos/tools/capture-scenery.mjs');
  assert.equal(record.bandM, NEAR_TREE_BAND_M);
  assert.ok(record.bandM >= record.rule.nearM + record.rule.holdM + 20, 'the band holds every tree within near reach of an eye beside the road');
});

/** The game's own layer given its crowns as installStreetCrowns gives them: every species' variants, each level read by readTreeGlb. */
function gameCrowns() {
  const layer = new FoliageLayer(false);
  const read = (file) => { const b = readFileSync(new URL(file + '.glb', MODELS)); return readTreeGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
  for (const [species, names] of Object.entries(TREE_MODELS)) {
    layer.setCrowns(Number(species), {
      variants: names.map((name) => {
        const [hero, near, far] = [read(name), read(name + '_lod1'), read(name + '_lod2')];
        return { hero: { bark: hero.bark, leaves: hero.leaves }, near: { bark: near.bark, leaves: near.leaves }, far: { bark: far.bark, leaves: far.leaves } };
      }),
      frontAndBackFaces: true,
    });
  }
  return layer;
}

test('a variant\'s near and close-up trees are the game\'s own models as its foliage layer bends them', () => {
  const layer = gameCrowns();
  const variants = Object.keys(record.variants).sort();
  assert.deepEqual(variants, ['0', '0.1', '0.2', '0.3', '0.4', '1', '1.1'], 'every variant of the broadleaves and conifers the street has');
  for (const v of variants) {
    const [species, index = '0'] = v.split('.');
    for (const [levelName, { level }] of Object.entries(NEAR_TREE_LEVELS)) {
      const ours = treePrototype(v, levelName);
      const tier = layer.tiers[Number(species)][Number(index)][level];
      assert.equal(tier.leaves.name, `sf:foliage:${v}:${level}:leaves`, 'the layer names its meshes as the capture reads them');
      for (const part of ['bark', 'leaves']) {
        const g = tier[part].geometry;
        for (const [key, attr] of [['position', 'position'], ['normal', 'normal'], ['uv', 'uv'], ['color', 'color']]) {
          assert.deepEqual(ours[part][key], Float32Array.from(g.attributes[attr].array), `${v} ${levelName} ${part}: ${key} as the game draws it`);
        }
        assert.deepEqual(ours[part].index, Uint32Array.from(g.index.array), `${v} ${levelName} ${part}: its triangles`);
      }
      assert.equal(ours.model, treeModel(v) + NEAR_TREE_LEVELS[levelName].suffix);
      const r = record.variants[v][levelName];
      assert.equal(r.model, ours.model);
      assert.equal(r.vertices, (ours.bark.position.length + ours.leaves.position.length) / 3);
      assert.equal(r.triangles, (ours.bark.index.length + ours.leaves.index.length) / 3);
    }
  }
  // (the close-up model is the finest: thousands of triangles where the near one has hundreds more than the far)
  for (const v of variants) assert.ok(record.variants[v].hero.triangles > 1.3 * record.variants[v].near.triangles, `${v}: close up finer than near`);
});

test('the leaves are drawn one side, as the game draws its models\' leaves: each card stored front and back', () => {
  // (tree-crowns.js gives the layer its models with frontAndBackFaces, and the layer draws their leaves FrontSide)
  assert.match(readFileSync(new URL('../../waterfront/street-canopy/tree-crowns.js', import.meta.url), 'utf8'), /\n\s+frontAndBackFaces: true, castShadow,\n/,
    'tree-crowns.js installStreetCrowns: the models\' crowns hold both faces');
  const layer = gameCrowns();
  for (const v of Object.keys(record.variants)) {
    const [species, index = '0'] = v.split('.');
    for (const [levelName, { level }] of Object.entries(NEAR_TREE_LEVELS)) {
      assert.equal(layer.tiers[Number(species)][Number(index)][level].leaves.material.side, THREE.FrontSide, `${v} ${levelName}: the game draws one side`);
      const { triangles, twinned: twins } = twinned(treePrototype(v, levelName).leaves);
      assert.ok(twoFacedShare({ triangles, twinned: twins }) && twins === triangles, `${v} ${levelName}: every card twice (${twins} of ${triangles})`);
    }
  }
  assert.ok(manifest.twoFaced.includes('sf-tree-leaves'), 'the scenery record names the street trees\' leaves one-sided');
});

const nearFile = new URL(record.file, dir);
test('near-trees.fcm holds each variant\'s levels as the record says, in its looks\' colours', { skip: !existsSync(nearFile) && 'near-trees.fcm not captured here' }, () => {
  const pack = readFCMesh(readFileSync(nearFile));
  const h = pack.header;
  const looks = record.looks;
  assert.deepEqual(looks.flatMap((l) => l.materials).sort((a, b) => a - b), h.materials.map((_, i) => i), 'a material per look and colour, each once');
  for (const look of looks) {
    assert.ok(look.colours.length >= 2 && look.colours.length <= (look.part === 'leaves' ? 8 : 3), `${look.name}: a few colours`);
    assert.match(look.name, look.part === 'leaves' ? /^sf-tree-leaves leaf-atlas-(broadleaf|conifer)\.webp$/ : /^sf-tree-bark bark-[a-z]+\.webp$/);
    for (const m of look.materials) {
      const mat = h.materials[m];
      assert.ok(mat.baseTex != null && mat.normalTex != null, `${look.name}: its picture and normal picture`);
      if (look.part === 'leaves') assert.equal(mat.alpha, 'mask', 'leaves are cut out of their cards');
      if (look.part === 'leaves') assert.ok(!mat.doubleSided, 'leaves one-sided: the model holds each card front and back');
    }
  }
  for (const [v, levels] of Object.entries(record.variants)) {
    for (const [levelName, r] of Object.entries(levels)) {
      const node = h.nodes[r.node];
      assert.equal(node.name, `near-tree:${v}:${levelName}`);
      assert.equal(node.parts.length, 2, 'bark, then leaves');
      const ours = treePrototype(v, levelName);
      node.parts.forEach((meta, k) => {
        const part = pack.part(meta), want = ours[k ? 'leaves' : 'bark'];
        assert.equal(looks[r.looks[k]].part, k ? 'leaves' : 'bark');
        assert.ok(looks[r.looks[k]].materials.includes(meta.material), `${node.name}: part ${k} in a colour of its look`);
        assert.deepEqual(part.positions, want.position, `${node.name}: part ${k} where the game's stands`);
        assert.deepEqual(part.normals, want.normal);
        assert.deepEqual(part.colors, want.color, `${node.name}: part ${k}'s colours, for the app to choose its look's colour by`);
        assert.deepEqual(part.indices, want.index);
        assert.ok(part.tangents && part.uvs, `${node.name}: part ${k} with uvs and tangents for its normal picture`);
      });
    }
  }
  // (how far a triangle's colour is from the one it is drawn in, in sRGB steps: about the facades' tints)
  assert.ok(record.colourError.p50 < 0.07 && record.colourError.p90 < 0.11, JSON.stringify(record.colourError));
});

test('the palette and the place of a tree come back as they went in', () => {
  // two clusters of colour, weighted: a few colours that stand for them, the same each time
  const samples = [[0.1, 0.2, 0.1, 5], [0.12, 0.22, 0.1, 5], [0.6, 0.6, 0.5, 3], [0.62, 0.6, 0.52, 1]];
  const p = paletteOf(samples, 2);
  assert.deepEqual(p, paletteOf(samples, 2));
  assert.equal(p.length, 2);
  assert.equal(nearestColour(p, 0.1, 0.2, 0.1), 0);
  assert.equal(nearestColour(p, 0.6, 0.6, 0.5), 1);
  const m = matrixOf({ x: 12.5, y: 3, z: -40, yaw: 2.1, scale: [1.2, 0.9, 1.05] });
  const back = placeOf(m);
  assert.deepEqual([back.x, back.y, back.z], [12.5, 3, -40]);
  assert.ok(Math.abs(back.yaw - 2.1) < 1e-12 && back.scale.every((s, k) => Math.abs(s - [1.2, 0.9, 1.05][k]) < 1e-12));
  // three's own compose of the same place (as setPlacements composes it) is that matrix
  const three = new THREE.Matrix4().compose(new THREE.Vector3(12.5, 3, -40), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 2.1), new THREE.Vector3(1.2, 0.9, 1.05));
  three.elements.forEach((e, k) => assert.ok(Math.abs(e - m[k]) < 1e-12, `element ${k}`));
});

test('the near and close-up picks are the game\'s own layer\'s, tree for tree, and the Swift kit\'s reference is fresh', async () => {
  const fresh = await exportNearTreesReference();
  assert.equal(readFileSync(NEAR_TREES_REFERENCE_FILE, 'utf8'), JSON.stringify(fresh) + '\n', 'stale: run node visionos/tools/export-reference.mjs');
  const trees = fresh.trees.map(([x, z, hero], i) => ({ id: i, x, z, hero: !!hero }));
  let last = new Map(), lx = Infinity, lz = Infinity, picked = 0, bound = 0;
  for (const step of fresh.steps) {
    const [x, z, near, hero] = step;
    const again = !(Math.hypot(x - lx, z - lz) < fresh.rule.repickM);
    assert.equal(again, step.length > 2, `the game picks again at ${x}, ${z} as the rule says`);
    if (!again) continue;
    lx = x; lz = z;
    last = pickNearTrees(trees, x, z, last, fresh.rule);
    const ours = [[], []];
    for (const [id, level] of last) ours[level === 2 ? 1 : 0].push(id);
    assert.deepEqual(ours.map((l) => l.sort((a, b) => a - b)), [near, hero], `the same trees near and close up at ${x}, ${z}`);
    picked++;
    if (hero.length === fresh.rule.heroLimit) bound++;
  }
  assert.ok(picked > 150 && bound > 0, `${picked} picks, ${bound} of them with every close-up place taken`);
});

const packFile = new URL(manifest.file, dir);
test('the pack holds every recorded tree in its chunk\'s trees node, tree by tree, and only those', { skip: !existsSync(packFile) && 'scenery.fcm not captured here' }, () => {
  const pack = readFCMesh(readFileSync(packFile));
  const h = pack.header, c = manifest.capture.chunkM;
  const rows = new Map(record.trees.map((row) => [row[0], row]));
  assert.equal(rows.size, record.trees.length, 'each tree once');
  const held = new Map();
  let nodes = 0;
  for (const n of h.nodes) {
    if (!n.name.endsWith(':trees')) continue;
    nodes++;
    const [, i, j] = /^scenery:(-?\d+)_(-?\d+):trees$/.exec(n.name).map(Number);
    assert.equal(h.nodes[n.parent].name, `scenery:${i}_${j}`, `${n.name}: under its chunk`);
    for (const q of n.extras.props) {
      assert.ok(!held.has(q.id), `${q.id}: held once`);
      held.set(q.id, q);
      const row = rows.get(q.id);
      assert.ok(row, `${q.id}: a recorded tree`);
      assert.ok(Math.abs(row[2] - q.foot[0]) < 1e-3 && Math.abs(row[4] - q.foot[2]) < 1e-3, `${q.id}: held at its foot`);
      assert.ok(Math.floor(q.foot[0] / c) === i && Math.floor(q.foot[2] / c) === j, `${q.id} in ${n.name}`);
      // (its far cards: the foliage layer's own, of its variant)
      const names = new Set(q.ranges.map(([k]) => h.materials[n.parts[k].material].name));
      assert.ok([...names].every((name) => /(^|: |, )sf-tree-(bark|leaves)(,|$)/.test(name)), `${q.id}: a street tree's bark and leaves`);
    }
  }
  assert.equal(nodes, record.nodes);
  assert.deepEqual([...held.keys()].sort(), [...rows.keys()].sort(), 'every recorded tree is held, and every held tree recorded');
  // the band: every tree within its reach of the drive's ways, as the capture took them
  const core = createDriveCore(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const band = corridorOf(core, slice, record.bandM + 1);
  for (const row of record.trees) assert.ok(band(row[2], row[4]), `${row[0]} within the band`);
  const ids = record.trees.map((row) => row[0]);
  assert.ok(ids.filter((id) => id.startsWith('tree:')).length > 2000 && ids.filter((id) => id.startsWith('tree@')).length > 1000, 'the slice\'s props among them under their ids, the rest under their places');
});

test('what the near trees add to a frame stays a headset-sized load', () => {
  const { most } = record;
  assert.ok(most.trees <= record.rule.nearLimit && most.hero <= record.rule.heroLimit);
  // (the most along the ways: 114 trees, 16 close up, 369k triangles in Golden Gate Park on Dec 18 2026;
  // the far cards they stand for leave the scenery, and the mesh is a part for each colour of a look)
  assert.ok(most.triangles < 420_000, `${most.triangles} near triangles at most, at ${most.at}`);
  assert.ok(record.looks.reduce((n, l) => n + l.materials.length, 0) <= 40, 'at most 40 parts in the near trees\' mesh');
  console.log(`near trees: ${record.trees.length} held beside the ways; at most ${most.trees} near, ${most.hero} close up, ${most.triangles} triangles (${most.at}); colour error p50 ${record.colourError.p50}, p90 ${record.colourError.p90}`);
});
