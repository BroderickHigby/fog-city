// The street trees near the cab, as the web game's foliage layer draws them (src/render/foliage.ts
// FoliageLayer.update): every street tree within FOLIAGE_NEAR_M (110 m) of the eye at its near level,
// the nearest FOLIAGE_HERO_LIMIT (16) within FOLIAGE_HERO_M (40 m) at its close-up ("hero") level,
// and the rest at the far level the scenery capture draws. The tree models are the game's own files
// (waterfront/street-canopy/tree-crowns.js: `<name>.glb` the close-up level, `<name>_lod1.glb` the
// near one, `<name>_lod2.glb` the far one), read by its own readTreeGlb, the leaves' normals bent
// and their inner and lower leaves darkened by its own bendLeafNormals as setCrowns bends each
// level. The far level read this way is the capture's far tree to the bit (near-trees.spec-node.mjs).
//
// capture-scenery.mjs's bake uses this module: it holds each tree the cab can come near in its
// chunk's trees node, tree by tree, and writes near-trees.fcm (the near and close-up models of each
// variant, and the colours their triangles take) with a record of every such tree in scenery.json
// (`nearTrees`). The app picks, as the game does, which trees are near and draws them in one mesh,
// leaving their far cards out of the trees node in place.
import { readFileSync } from 'node:fs';
import { readTreeGlb, TREE_MODELS } from '../../waterfront/street-canopy/tree-crowns.js';
import { bendLeafNormals } from '../../src/render/leaf-look.ts';
import { FOLIAGE_NEAR_M, FOLIAGE_HERO_M, FOLIAGE_FAR_M, FOLIAGE_LEVEL_HOLD_M, FOLIAGE_NEAR_LIMIT, FOLIAGE_HERO_LIMIT } from '../../src/render/foliage.ts';

const root = new URL('../../', import.meta.url);
const FOLIAGE_SOURCE = new URL('src/render/foliage.ts', root);
const MODELS = new URL('public/models/vegetation/', root);

/**
 * The game's rule for a tree's level, its numbers read from foliage.ts: near within `nearM` (held
 * `holdM` further once near), close-up within `heroM` (held likewise), at most `nearLimit` near and
 * `heroLimit` close-up at once, the nearest first; picked again once the eye has moved `repickM`
 * (REPICK_M, which the module does not export: read from its source).
 */
export function nearTreeRule() {
  const repick = /\nconst REPICK_M = (\d+(?:\.\d+)?);/.exec(readFileSync(FOLIAGE_SOURCE, 'utf8'));
  if (!repick) throw new Error('src/render/foliage.ts no longer says `const REPICK_M = <metres>;`');
  return { nearM: FOLIAGE_NEAR_M, heroM: FOLIAGE_HERO_M, farM: FOLIAGE_FAR_M, holdM: FOLIAGE_LEVEL_HOLD_M, nearLimit: FOLIAGE_NEAR_LIMIT, heroLimit: FOLIAGE_HERO_LIMIT, repickM: Number(repick[1]) };
}

/**
 * The levels the app draws in place of the far one, as FoliageLayer.setCrowns makes them from a
 * variant's models: level 0 (near) is the `_lod1` file, level 2 (close-up) the model itself, and
 * each one's leaves are bent `amount` toward the crown and darkened `occlusion` at its core
 * (`amount: level === 1 ? 0.45 : 0.6, occlusion: level === 1 ? 0.2 : 0.35`).
 */
export const NEAR_TREE_LEVELS = Object.freeze({
  near: { level: 0, suffix: '_lod1', amount: 0.6, occlusion: 0.35 },
  hero: { level: 2, suffix: '', amount: 0.6, occlusion: 0.35 },
});

/** The model file a foliage variant draws (`<species>` or `<species>.<variant>`, as the layer names its meshes), or null. */
export function treeModel(variant) {
  const [species, index = '0'] = String(variant).split('.');
  return TREE_MODELS[species]?.[Number(index)] ?? null;
}

/**
 * A variant's tree at a level, as the game's layer draws it: `{ bark, leaves }`, each with
 * positions, normals, uvs (as the file has them, glTF's top-left origin), colours (three a vertex,
 * linear) and indices. Null for a variant without models (the plane trees of species 2).
 */
export function treePrototype(variant, levelName) {
  const name = treeModel(variant), level = NEAR_TREE_LEVELS[levelName];
  if (!name || !level) return null;
  const buffer = readFileSync(new URL(name + level.suffix + '.glb', MODELS));
  const tree = readTreeGlb(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
  bendLeafNormals(tree.leaves, { amount: level.amount, occlusion: level.occlusion });
  const plain = (g) => ({
    position: Float32Array.from(g.attributes.position.array), normal: Float32Array.from(g.attributes.normal.array),
    uv: Float32Array.from(g.attributes.uv.array), color: Float32Array.from(g.attributes.color.array), index: Uint32Array.from(g.index.array),
  });
  return { model: name + level.suffix, bark: plain(tree.bark), leaves: plain(tree.leaves) };
}

/**
 * Which trees the game draws near and close up from the eye at (x, z): foliage.ts
 * FoliageLayer.update, tree for tree. `trees`: `{ id, x, z, hero }` (`hero`: the variant has a
 * close-up level); `last`: the levels picked last time (id -> 0 near, 2 close-up; a tree not in it
 * was far, or not yet seen). Returns the new picks the same way. The game sorts its candidates by
 * distance, then x, then z, and counts every near tree, whatever its species, against the limit.
 */
export function pickNearTrees(trees, x, z, last = new Map(), rule = nearTreeRule()) {
  const candidates = [];
  for (const t of trees) {
    const distance = Math.hypot(x - t.x, z - t.z);
    if (distance <= rule.farM) candidates.push({ t, distance });
  }
  candidates.sort((a, b) => a.distance - b.distance || a.t.x - b.t.x || a.t.z - b.t.z);
  const picks = new Map();
  let near = 0, hero = 0;
  for (const { t, distance } of candidates) {
    const was = last.get(t.id);
    const isNear = distance <= rule.nearM + (was !== undefined && was !== 1 ? rule.holdM : 0) && near < rule.nearLimit;
    if (!isNear) continue;
    const isHero = !!t.hero && distance <= rule.heroM + (was === 2 ? rule.holdM : 0) && hero < rule.heroLimit;
    picks.set(t.id, isHero ? 2 : 0);
    near++;
    if (isHero) hero++;
  }
  return picks;
}

/**
 * A few colours that stand for many (linear RGB, weighted): k-means from seeds spread over the
 * colours' brightness, a fixed number of rounds, so the same colours give the same palette.
 * `samples`: `[r, g, b, weight]` each.
 */
export function paletteOf(samples, k) {
  const list = samples.filter((s) => s[3] > 0).sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]) || a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  if (!list.length) return [];
  const total = list.reduce((n, s) => n + s[3], 0);
  // seeds: the colours at the middle of k equal shares of the weight, darkest first
  let centres = [];
  for (let j = 0, acc = 0, i = 0; j < k; j++) {
    const at = (j + 0.5) * total / k;
    while (i < list.length - 1 && acc + list[i][3] < at) acc += list[i++][3];
    const c = list[i].slice(0, 3);
    if (!centres.some((e) => e[0] === c[0] && e[1] === c[1] && e[2] === c[2])) centres.push(c);
  }
  for (let round = 0; round < 24; round++) {
    const sum = centres.map(() => [0, 0, 0, 0]);
    for (const s of list) {
      const j = nearestColour(centres, s[0], s[1], s[2]);
      sum[j][0] += s[0] * s[3]; sum[j][1] += s[1] * s[3]; sum[j][2] += s[2] * s[3]; sum[j][3] += s[3];
    }
    centres = centres.map((c, j) => (sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : c));
  }
  // (to 1/1024, so the materials made of them are the same from one bake to the next)
  return centres.map((c) => c.map((v) => Math.round(v * 1024) / 1024));
}

/** The palette entry nearest a colour (straight-line distance in linear RGB; the first of equals). */
export function nearestColour(centres, r, g, b) {
  let best = 0, least = Infinity;
  for (let j = 0; j < centres.length; j++) {
    const c = centres[j], d = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2;
    if (d < least) { least = d; best = j; }
  }
  return best;
}

/**
 * A tree's place as the game's layer puts it: its instance matrices (column-major) are a turn about
 * +y and a scale per axis at its foot (setPlacements' compose, the crown's shape scale, the trunk's
 * widening). Returns `{ x, y, z, yaw, scale: [sx, sy, sz] }`, yaw as three's makeRotationY reads.
 */
export function placeOf(m) {
  const sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]), sz = Math.hypot(m[8], m[9], m[10]);
  return { x: m[12], y: m[13], z: m[14], yaw: Math.atan2(m[8] / sz, m[0] / sx), scale: [sx, sy, sz] };
}

/** placeOf's matrix again (column-major): translate * rotateY(yaw) * scale. */
export function matrixOf({ x, y, z, yaw, scale: [sx, sy, sz] }) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [c * sx, 0, -s * sx, 0, 0, sy, 0, 0, s * sz, 0, c * sz, 0, x, y, z, 1];
}
