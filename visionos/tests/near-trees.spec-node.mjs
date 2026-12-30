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
import { nearTreeRule, pickNearTrees, treePrototype, treeModel, NEAR_TREE_LEVELS, placeOf, matrixOf, paletteOf, nearestColour, groveRule, groveTreePrototype, groveHeight, groveFillPlace, pickGroveTrees, GROVE_LEVELS } from '../tools/near-trees.mjs';
import { NEAR_TREE_BAND_M, SCENERY_DIR, corridorOf, twinned, twoFacedShare } from '../tools/capture-scenery.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { createDriveCore } from '../core/drive-core.mjs';
import { exportNearTreesReference, NEAR_TREES_REFERENCE_FILE, exportGrovesReference, GROVES_REFERENCE_FILE } from '../tools/export-reference.mjs';
import { gameGroves, GROVE_MESH } from '../tools/game-groves.mjs';

const dir = SCENERY_DIR('embarcadero');
const manifest = JSON.parse(readFileSync(new URL('scenery.json', dir), 'utf8'));
const record = manifest.nearTrees;
const groves = record.groves;
/** The street trees' variants, and Golden Gate Park's (`park:<species>.<n>`). */
const isGrove = (v) => v.startsWith('park:');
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
  const variants = Object.keys(record.variants).filter((v) => !isGrove(v)).sort();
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
  assert.match(readFileSync(new URL('../../waterfront/street-canopy/tree-crowns.js', import.meta.url), 'utf8'), /\n\s+frontAndBackFaces: true, castShadow, heroesLater: true,\n/,
    'tree-crowns.js installStreetCrowns: the models\' crowns hold both faces');
  const layer = gameCrowns();
  for (const v of Object.keys(record.variants).filter((v) => !isGrove(v))) {
    const [species, index = '0'] = v.split('.');
    for (const [levelName, { level }] of Object.entries(NEAR_TREE_LEVELS)) {
      assert.equal(layer.tiers[Number(species)][Number(index)][level].leaves.material.side, THREE.FrontSide, `${v} ${levelName}: the game draws one side`);
      const { triangles, twinned: twins } = twinned(treePrototype(v, levelName).leaves);
      assert.ok(twoFacedShare({ triangles, twinned: twins }) && twins === triangles, `${v} ${levelName}: every card twice (${twins} of ${triangles})`);
    }
  }
  assert.ok(manifest.twoFaced.includes('sf-tree-leaves'), 'the scenery record names the street trees\' leaves one-sided');
  // (the groves draw their leaves and fills DoubleSide, groves.js leafMat and fillMat: both sides here too)
  assert.ok(!manifest.twoFaced.includes('park-tree-leaves'), 'Golden Gate Park\'s leaves two-sided, as the groves draw them');
});

const nearFile = new URL(record.file, dir);
test('near-trees.fcm holds each variant\'s levels as the record says, in its looks\' colours', { skip: !existsSync(nearFile) && 'near-trees.fcm not captured here' }, () => {
  const pack = readFCMesh(readFileSync(nearFile));
  const h = pack.header;
  const looks = record.looks;
  assert.deepEqual(looks.flatMap((l) => l.materials).sort((a, b) => a - b), h.materials.map((_, i) => i), 'a material per look and colour, each once');
  for (const look of looks) {
    const park = look.name.startsWith('park-tree-');
    assert.ok(look.colours.length >= 2 && look.colours.length <= { leaves: 8, bark: 3, fill: 4 }[look.part], `${look.name}: a few colours`);
    assert.match(look.name, park ? new RegExp(`^park-tree-${look.part}$`) : look.part === 'leaves' ? /^sf-tree-leaves leaf-atlas-(broadleaf|conifer)\.webp$/ : /^sf-tree-bark bark-[a-z]+\.webp$/);
    for (const m of look.materials) {
      const mat = h.materials[m];
      assert.ok(mat.baseTex != null && mat.normalTex != null, `${look.name}: its picture and normal picture`);
      if (look.part !== 'bark') assert.equal(mat.alpha, 'mask', 'leaves are cut out of their cards');
      if (look.part !== 'bark') assert.equal(!!mat.doubleSided, park, park ? 'the groves\' leaves two-sided, as the groves draw them' : 'leaves one-sided: the model holds each card front and back');
    }
  }
  for (const [v, levels] of Object.entries(record.variants)) {
    for (const [levelName, r] of Object.entries(levels)) {
      const node = h.nodes[r.node];
      assert.equal(node.name, `near-tree:${v}:${levelName}`);
      const fill = levelName === 'fill';
      assert.equal(node.parts.length, fill ? 1 : 2, fill ? 'the fill: leaves alone' : 'bark, then leaves');
      const ours = isGrove(v) ? groveTreePrototype(v, levelName) : treePrototype(v, levelName);
      node.parts.forEach((meta, k) => {
        const leaves = fill || k > 0, part = pack.part(meta), want = ours[leaves ? 'leaves' : 'bark'];
        assert.equal(looks[r.looks[k]].part, fill ? 'fill' : leaves ? 'leaves' : 'bark');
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
  const all = [...record.trees, ...(groves?.trees ?? [])];
  const rows = new Map(all.map((row) => [row[0], row]));
  assert.equal(rows.size, all.length, 'each tree once');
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
      const kind = q.id.startsWith('grove@') ? 'park-tree' : 'sf-tree';
      assert.ok([...names].every((name) => new RegExp(`(^|: |, )${kind}-(bark|leaves)(,|$)`).test(name)), `${q.id}: a ${kind === 'park-tree' ? 'park' : 'street'} tree's bark and leaves`);
    }
  }
  assert.equal(nodes, record.nodes);
  assert.deepEqual([...held.keys()].sort(), [...rows.keys()].sort(), 'every recorded tree is held, and every held tree recorded');
  // the band: every tree within its reach of the drive's ways, as the capture took them
  const core = createDriveCore(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const band = corridorOf(core, slice, record.bandM + 1);
  for (const row of all) assert.ok(band(row[2], row[4]), `${row[0]} within the band`);
  const ids = record.trees.map((row) => row[0]);
  // (1,916 and 987 on the drive to Fort Point, Dec 29 2026; over 2,000 and 1,000 while the ride went through Golden Gate Park)
  assert.ok(ids.filter((id) => id.startsWith('tree:')).length > 1800 && ids.filter((id) => id.startsWith('tree@')).length > 900, 'the slice\'s props among them under their ids, the rest under their places');
});

test('what the near trees add to a frame stays a headset-sized load', () => {
  const { most } = record;
  assert.ok(most.trees <= record.rule.nearLimit && most.hero <= record.rule.heroLimit);
  // (the most along the ways: 114 trees, 16 close up, 369k triangles in Golden Gate Park on Dec 18 2026;
  // 126 trees, 16 close up, 436k in the Presidio's forest on the way to Fort Point on Dec 29, the game's
  // own picks (README hardware item 59 times a frame there); the far cards they stand for leave the
  // scenery, and the mesh is a part for each colour of a look)
  assert.ok(most.triangles < 450_000, `${most.triangles} near triangles at most, at ${most.at}`);
  const street = record.looks.filter((l) => !l.name.startsWith('park-tree-'));
  // (42 since Dec 29: today's game gives its variants their own barks, six of them, and leaf colours)
  assert.ok(street.reduce((n, l) => n + l.materials.length, 0) <= 48, 'at most 48 parts in the near trees\' mesh');
  // (and Golden Gate Park's: their bark, leaves and fill in each species' looks, a part each in the groves' mesh)
  assert.ok(record.looks.reduce((n, l) => n + l.materials.length, 0) <= 100, 'at most 100 materials in near-trees.fcm');
  console.log(`near trees: ${record.trees.length} held beside the ways; at most ${most.trees} near, ${most.hero} close up, ${most.triangles} triangles (${most.at}); colour error p50 ${record.colourError.p50}, p90 ${record.colourError.p90}`);
});

test('the groves keep the game\'s own rule and models: each level as groves.js reads and bends it, the fill its light crown darker', async () => {
  const game = await import('../../waterfront/golden-gate-park/groves.js');
  const rule = groveRule();
  assert.deepEqual([rule.heroM, rule.nearM, rule.fillM, rule.cardM, rule.lowCardM, rule.midM], [game.HERO_M, game.NEAR_M, game.FILL_M, game.CARD_M, game.LOW_CARD_M, game.MID_M], 'groves.js: 34 m full, 150 m light, the fill within 90 m');
  // (the thin conifers' fill out to NEAR_M; the pictures past CARD_M the capture is served off, so the app draws those trees in 3D)
  assert.deepEqual(rule.fillNear, ['cypress', 'pine']);
  assert.ok(rule.cardM > rule.nearM, 'no tree the app draws near is ever a picture in the game');
  if (groves) {
    const { heroM, nearM, fillM, fillNear, moveM, seconds, centre, foot, fill: { drop, turn, scale } } = rule;
    assert.deepEqual(groves.rule, { heroM, nearM, fillM, fillNear, moveM, seconds, centre, foot, fill: { drop, turn, scale } }, 'stale: run node visionos/tools/capture-scenery.mjs');
  }
  // the game's own meshes, on the pack's trees (each variant the pack has a tree of): bark and leaves, and the fill
  const g = await gameGroves(groves?.trees ?? []);
  try {
    const group = g.groves.group;
    const seen = new Map(), names = new Set();
    let compared = 0;
    for (const mesh of group.children) {
      const name = GROVE_MESH.exec(mesh.name);
      if (!mesh.isInstancedMesh || !name) continue;
      const [, v, level, fill] = name, variant = `park:${v}`;
      const levelName = Object.keys(GROVE_LEVELS).find((k) => GROVE_LEVELS[k].level === Number(level));
      const part = fill ? 'fill' : seen.has(mesh.name) ? 'leaves' : 'bark';
      seen.set(mesh.name, true);
      names.add(variant);
      const ours = groveTreePrototype(variant, fill ? 'fill' : levelName);
      assert.ok(ours, `${mesh.name}: a level we make`);
      const want = ours[fill ? 'leaves' : part], geo = mesh.geometry;
      assert.deepEqual(want.position, Float32Array.from(geo.attributes.position.array), `${mesh.name} ${part}: where the game's stands`);
      assert.deepEqual(want.normal, Float32Array.from(geo.attributes.normal.array), `${mesh.name} ${part}: bent as the game bends it`);
      assert.deepEqual(want.color, Float32Array.from(geo.attributes.color.array));
      assert.deepEqual(want.index, Uint32Array.from(geo.index.array));
      if (fill) {
        const leaves = group.children.find((m) => m !== mesh && m.name === mesh.name.replace(/ fill$/, '') && m.material.alphaTest > 0);
        assert.ok(leaves.material.color.clone().multiplyScalar(rule.fill.colour).equals(mesh.material.color), `${mesh.name}: its leaves' colour times ${rule.fill.colour}`);
        assert.equal(mesh.material.roughness, rule.fill.roughness);
      }
      compared++;
    }
    if (groves) {
      for (const v of names) assert.ok(Math.abs(groveHeight(v) - groves.heights[v]) < 1e-5, `${v}: the height the groves size its trees by`);
      assert.ok(compared >= 30, `${compared} of the game's meshes compared`);
    }
  } finally {
    g.done();
  }
});

test('with no grove trees in the pack, the Swift kit\'s groves reference says why, keeps the game\'s rule and is fresh', { skip: !!groves && 'the pack holds grove trees' }, async () => {
  const fresh = await exportGrovesReference();
  assert.equal(readFileSync(GROVES_REFERENCE_FILE, 'utf8'), JSON.stringify(fresh) + '\n', 'stale: run node visionos/tools/export-reference.mjs');
  assert.match(fresh.skipped, /Golden Gate Park/);
  assert.deepEqual([fresh.trees, fresh.species, fresh.steps], [[], [], []]);
  const { heroM, nearM, fillM, fillNear, moveM, seconds, centre, foot, fill: { drop, turn, scale } } = groveRule();
  assert.deepEqual(fresh.rule, { heroM, nearM, fillM, fillNear, moveM, seconds, centre, foot, fill: { drop, turn, scale } });
});

test('the near groves are the game\'s own, tree for tree, along the park ride: levels, fills, places and tints, and the Swift kit\'s reference is fresh', { skip: !groves && 'the pack holds no grove trees' }, async () => {
  const fresh = await exportGrovesReference();
  assert.equal(readFileSync(GROVES_REFERENCE_FILE, 'utf8'), JSON.stringify(fresh) + '\n', 'stale: run node visionos/tools/export-reference.mjs');
  // our picks against the game's, from the same eye on the same clock (pickGroveTrees: what the app's GrovePicker does)
  const trees = fresh.trees.map(([x, centre, z, fill], id) => ({ id, x, centre, z, fill: !!fill, species: fresh.species[id] }));
  let last = null, lastAt = -Infinity, buckets = 0, byClock = 0, most = 0, mostHero = 0;
  for (const step of fresh.steps) {
    const [x, y, z, t, hero, near, fill] = step;
    const moved = !last || Math.hypot(x - last[0], y - last[1], z - last[2]) > fresh.rule.moveM;
    const again = moved || t - lastAt > fresh.rule.seconds;
    assert.equal(again, step.length > 4, `the game buckets again at ${x}, ${z} (${t} s) as the rule says`);
    if (!again) continue;
    if (!moved) byClock++;
    last = [x, y, z]; lastAt = t;
    const picks = pickGroveTrees(trees, x, y, z, fresh.rule);
    const ours = [[], [], []];
    for (const [id, p] of picks) { ours[p.level].push(id); if (p.fill) ours[2].push(id); }
    assert.deepEqual(ours.map((l) => l.sort((a, b) => a - b)), [hero, near, fill], `the same trees full, light and filled at ${x}, ${z}`);
    buckets++;
    most = Math.max(most, hero.length + near.length);
    mostHero = Math.max(mostHero, hero.length);
  }
  assert.ok(buckets > 50 && byClock > 0 && most > 100 && mostHero > 0, `${buckets} buckets (${byClock} by the clock), at most ${most} near, ${mostHero} at the full model`);
  // and where the game stands each, its fill and its tint, against the pack's rows
  const g = await gameGroves(groves.trees);
  try {
    const rule = { ...groveRule(), ...groves.rule };
    let checked = 0, fills = 0;
    for (const [x, y, z, t] of fresh.steps.filter((step) => step.length > 4).filter((_, k) => k % 10 === 0)) {
      g.update([x, y, z], t + 1000);
      for (const d of g.drawn()) {
        const row = groves.trees[d.row];
        assert.deepEqual(row.slice(9, 12), row.slice(6, 9), `${row[0]}: its bark scaled as its leaves`);
        const place = { x: row[2], y: row[3], z: row[4], yaw: row[5], scale: row.slice(6, 9) };
        const near = (a, b, tol, what) => a.forEach((e, k) => assert.ok(Math.abs(e - b[k]) < tol, `${row[0]}: ${what} ${k}: ${e} vs the game's ${b[k]}`));
        near(matrixOf(place), d.matrix, 2e-3, 'its matrix');
        near(row.slice(12, 15), d.tint, 2e-4, 'its tint');
        if (d.fill) {
          near(matrixOf(groveFillPlace(place, row[7] * groves.heights[row[1]], rule)), d.fill, 2e-3, 'its fill\'s matrix');
          fills++;
        }
        checked++;
      }
    }
    assert.ok(checked > 500 && fills > 100, `${checked} trees and ${fills} fills placed as the game places them`);
  } finally {
    g.done();
  }
});

test('the pack holds Golden Gate Park\'s trees near the ways at the groves\' levels, and their load stays headset-sized', { skip: !groves && 'the pack holds no grove trees' }, () => {
  const variants = Object.keys(record.variants).filter(isGrove).sort();
  assert.deepEqual(variants.map((v) => v.replace(/\.\d+$/, '')).filter((v, i, a) => a.indexOf(v) === i), ['park:cypress', 'park:eucalyptus', 'park:pine', 'park:round', 'park:spreading'], 'every species of the groves');
  for (const v of variants) {
    const levels = record.variants[v];
    assert.ok(levels.near && levels.hero, `${v}: its light and full models`);
    assert.ok(levels.hero.triangles > levels.near.triangles, `${v}: the full model the finer`);
    assert.deepEqual(levels.near.plain, [0], `${v}: its bark untinted, as the groves draw it`);
    assert.equal(!!levels.fill, !v.startsWith('park:eucalyptus'), `${v}: a fill but for the eucalyptus`);
    if (levels.fill) assert.equal(levels.fill.looks.length, 1, `${v}: the fill is its leaves alone`);
  }
  const ids = groves.trees.map((row) => row[0]);
  assert.equal(new Set(ids).size, ids.length, 'each tree once');
  assert.ok(ids.every((id) => id.startsWith('grove@')), 'held under their places');
  assert.ok(groves.trees.length > 1500, `${groves.trees.length} grove trees near the ways`);
  for (const row of groves.trees) assert.ok(record.variants[row[1]], `${row[0]}: a variant the pack carries`);
  // (the most near at once along the ways: the groves draw every tree in reach, no limit)
  const { most, capacity } = groves;
  assert.ok(most.trees > 100 && most.hero > 0 && most.fill > 0, JSON.stringify(most));
  assert.ok(most.triangles < 1_200_000, `${most.triangles} grove triangles near at most, at ${most.at}`);
  assert.ok(capacity.vertices >= most.vertices && capacity.triangles.reduce((n, t) => n + t, 0) >= most.triangles, 'room for the most');
  console.log(`near groves: ${groves.trees.length} beside the ways; at most ${most.trees} near, ${most.hero} at the full model, ${most.fill} filled, ${most.triangles} triangles (${most.at})`);
});
