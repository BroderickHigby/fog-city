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
import { eucalyptus } from '../../waterfront/panhandle/eucalyptus.mjs';
import { airy } from '../../waterfront/golden-gate-park/groves.js';
import { Box3, BufferAttribute, BufferGeometry } from 'three';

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

// ---- Golden Gate Park's trees (waterfront/golden-gate-park/groves.js), as its groves draw them near:
// the full model within GROVE HERO_M (34 m) of the eye, the light model within NEAR_M (150 m) with a
// turned, darker fill copy of its crown within FILL_M (90 m), the thin conifers' (cypress, pine) within
// NEAR_M, the lightest beyond (what the capture draws; the game's pictures past CARD_M are served off). A tree's distance is to a point 0.4 of its height above its ground, in three dimensions; the
// groves bucket again when the eye has gone 8 m or a second has passed. No limits: every tree in reach.
const GROVES_SOURCE = new URL('waterfront/golden-gate-park/groves.js', root);
/** The groves' species with model files (the blue gums are made by panhandle/eucalyptus.mjs). */
const GROVE_MODELS = Object.freeze({ cypress: 'conifer-cypress', pine: 'conifer-pine', round: 'broadleaf-round', spreading: 'broadleaf-spreading' });
/** The levels the app draws near, as the groves name them: 0 the full model ("hero"), 1 the light one ("near"), 2 the lightest ("far", the capture's). */
export const GROVE_LEVELS = Object.freeze({ hero: { level: 0, suffix: '', euc: 'hero' }, near: { level: 1, suffix: '_lod1', euc: 'near' }, far: { level: 2, suffix: '_lod2', euc: 'far' } });

const groveLine = (src, re, what) => {
  const m = re.exec(src);
  if (!m) throw new Error(`waterfront/golden-gate-park/groves.js no longer has ${what}`);
  return m.slice(1).map(Number);
};

/**
 * The groves' rule and the numbers of their placing, read from groves.js: its exported distances, and
 * from its source the rest (bucket(): the distance's height share, the fill's drop, turn, scale and
 * colour; update(): how far the eye goes or how long passes before it buckets again; load(): how the
 * models' leaves are bent).
 */
export function groveRule() {
  const src = readFileSync(GROVES_SOURCE, 'utf8');
  const [heroM, nearM, fillM, cardM, lowCardM, midM] = groveLine(src, /\nexport const HERO_M = ([\d.]+), NEAR_M = ([\d.]+), FILL_M = ([\d.]+), CARD_M = ([\d.]+), LOW_CARD_M = ([\d.]+), MID_M = ([\d.]+),/, 'its HERO_M, NEAR_M, FILL_M, CARD_M, LOW_CARD_M, MID_M line');
  // (bucket(): `m.fill && d < (t.species === 'cypress' || t.species === 'pine' ? NEAR_M : FILL_M)`, the thin conifers' fill out to NEAR_M)
  const fillNear = /if \(m\.fill && d < \(t\.species === '(\w+)' \|\| t\.species === '(\w+)' \? NEAR_M : FILL_M\)\) \{/.exec(src)?.slice(1);
  if (!fillNear) throw new Error('waterfront/golden-gate-park/groves.js no longer has the fill\'s reach by species');
  const [centre] = groveLine(src, /d = Math\.hypot\(t\.x - eye\.x, y \+ t\.height \* ([\d.]+) - eye\.y, t\.z - eye\.z\)/, 'the distance to 0.4 of a tree\'s height');
  // (the tree's own turn, `(t.seed % 628) / 100`, is set in the same line: placeOf takes it from the drawn matrix)
  const [foot] = groveLine(src, /mtx\.compose\(pos\.set\(t\.x, y - ([\d.]+), t\.z\), q\.setFromAxisAngle\(yAxis, \(t\.seed % 628\) \/ 100\), scl\.set\(w, k, w\)\)/, 'a tree\'s foot below its ground');
  const [turn] = groveLine(src, /q\.setFromAxisAngle\(yAxis, \(t\.seed % 628\) \/ 100 \+ ([\d.]+)\);/, 'the fill\'s turn');
  const [fillFoot, drop, sw, sh, sw2] = groveLine(src, /pos\.set\(t\.x, y - ([\d.]+) - t\.height \* ([\d.]+), t\.z\), q, scl\.set\(w \* ([\d.]+), k \* ([\d.]+), w \* ([\d.]+)\)\)/, 'the fill\'s place');
  if (fillFoot !== foot || sw2 !== sw) throw new Error('groves.js: the fill no longer stands as it did');
  const [, roughness, colour] = groveLine(src, /alphaTest: ([\d.]+), side: T\.DoubleSide, roughness: ([\d.]+), color: m\.color\.clone\(\)\.multiplyScalar\(([\d.]+)\) \}\), \{ through/, 'the fill\'s look');
  const [moveM, ms] = groveLine(src, /Math\.hypot\(eye\.x - lastEye\.x, eye\.y - lastEye\.y, eye\.z - lastEye\.z\) > ([\d.]+) \|\| now - lastAt > (\d+)/, 'when it buckets again');
  const [glbNear, glbFar, glbNearOcc, glbFarOcc] = groveLine(src, /bendLeafNormals\(l\.leaves, \{ amount: i < 2 \? ([\d.]+) : ([\d.]+), occlusion: i < 2 \? ([\d.]+) : ([\d.]+) \}\)/, 'the models\' leaves bent');
  // (the blue gums' crowns are bent, then made airy: groves.js airy, clumps of their own tone, lighter above, turned to the sky)
  const [eucAmount, eucOcclusion] = groveLine(src, /leaves: airy\(bendLeafNormals\(geo\(e\.leaves\), \{ amount: ([\d.]+), occlusion: ([\d.]+) \}\)\)/, 'the blue gums\' leaves bent and made airy');
  const [eucHeight] = groveLine(src, /const e = eucalyptus\(v, lv, (\d+)\);/, 'the blue gums\' make');
  return {
    heroM, nearM, fillM, fillNear, cardM, lowCardM, midM, moveM, seconds: ms / 1000, centre, foot,
    fill: { drop, turn, scale: [sw, sh, sw], colour, roughness },
    bend: { models: [[glbNear, glbNearOcc], [glbNear, glbNearOcc], [glbFar, glbFarOcc]], eucalyptus: [eucAmount, eucOcclusion], eucalyptusHeight: eucHeight },
  };
}

/** A grove variant's name as the capture keeps it, `park:<species>.<variant>`, split. Null for any other. */
export function groveVariant(variant) {
  const m = /^park:(eucalyptus|cypress|pine|round|spreading)\.(\d+)$/.exec(String(variant));
  return m ? { species: m[1], index: Number(m[2]) } : null;
}

const plainGeometry = (g) => ({
  position: Float32Array.from(g.attributes.position.array), normal: Float32Array.from(g.attributes.normal.array),
  uv: Float32Array.from(g.attributes.uv.array), color: Float32Array.from(g.attributes.color.array), index: Uint32Array.from(g.index.array),
});
/** groves.js load()'s geo(): a made tree's arrays as a geometry. */
const groveGeometry = (o) => {
  const g = new BufferGeometry();
  for (const k of ['position', 'normal', 'uv', 'color']) g.setAttribute(k, new BufferAttribute(o[k], k === 'uv' ? 2 : 3));
  g.setIndex(new BufferAttribute(o.index, 1));
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
};
const groveLevels = new Map();
/** A grove variant's three levels as groves.js load() makes them (bark and leaves geometries, the leaves bent). */
function groveModels(variant) {
  if (groveLevels.has(variant)) return groveLevels.get(variant);
  const v = groveVariant(variant);
  if (!v) return null;
  const rule = groveRule();
  let levels;
  if (v.species === 'eucalyptus') {
    if (v.index > 2) return null;
    levels = ['hero', 'near', 'far'].map((lv) => {
      const e = eucalyptus(v.index, lv, rule.bend.eucalyptusHeight);
      return { bark: groveGeometry(e.bark), leaves: airy(bendLeafNormals(groveGeometry(e.leaves), { amount: rule.bend.eucalyptus[0], occlusion: rule.bend.eucalyptus[1] })), model: `eucalyptus(${v.index}, ${lv})` };
    });
  } else {
    if (v.index !== 0) return null;
    levels = Object.values(GROVE_LEVELS).map(({ suffix }, i) => {
      const buffer = readFileSync(new URL(GROVE_MODELS[v.species] + suffix + '.glb', MODELS));
      const tree = readTreeGlb(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
      bendLeafNormals(tree.leaves, { amount: rule.bend.models[i][0], occlusion: rule.bend.models[i][1] });
      return { bark: tree.bark, leaves: tree.leaves, model: GROVE_MODELS[v.species] + suffix };
    });
  }
  groveLevels.set(variant, levels);
  return levels;
}

/**
 * A grove variant's tree at a level as the groves draw it: `{ model, bark, leaves }` as treePrototype
 * gives a street tree's, or for `fill` the turned copy of the crown (`{ model, leaves }`: the light
 * level's leaves, as groves.js gives the fill `lods[1].leaves`). Null for a variant the groves do not
 * make or a blue gum's fill (they have none).
 */
export function groveTreePrototype(variant, levelName) {
  const levels = groveModels(variant);
  if (!levels) return null;
  if (levelName === 'fill') {
    if (groveVariant(variant).species === 'eucalyptus') return null;
    return { model: levels[1].model + ' fill', leaves: plainGeometry(levels[1].leaves) };
  }
  const level = GROVE_LEVELS[levelName];
  if (!level) return null;
  const l = levels[level.level];
  return { model: l.model, bark: plainGeometry(l.bark), leaves: plainGeometry(l.leaves) };
}

/** A grove variant's height as the groves size a tree by it (the full model's bark and leaves, from its ground up). */
export function groveHeight(variant) {
  const levels = groveModels(variant);
  if (!levels) return null;
  for (const g of [levels[0].bark, levels[0].leaves]) if (!g.boundingBox) g.computeBoundingBox();
  const box = new Box3().copy(levels[0].bark.boundingBox).union(levels[0].leaves.boundingBox);
  return box.max.y - Math.max(0, box.min.y);
}

/**
 * Which grove trees the groves draw near from the eye at (x, y, z): groves.js bucket(), tree for tree.
 * `trees`: `{ id, x, z, centre, fill, species }` (`centre`: the height the distance is taken to, foot + rule.foot
 * + rule.centre * height; `fill`: the variant has a fill; a species of `rule.fillNear` has it out to NEAR_M).
 * Returns id -> { level: 0 close up | 1 near, fill } for each tree drawn near (one past NEAR_M is the capture's).
 */
export function pickGroveTrees(trees, x, y, z, rule = groveRule()) {
  const picks = new Map();
  for (const t of trees) {
    const d = Math.hypot(t.x - x, t.centre - y, t.z - z);
    if (!(d < rule.nearM)) continue;
    picks.set(t.id, { level: d < rule.heroM ? 0 : 1, fill: !!t.fill && d < ((rule.fillNear ?? []).includes(t.species) ? rule.nearM : rule.fillM) });
  }
  return picks;
}

/** A grove tree's height from its record's leaves scale (k = height / the variant's height). */
export const groveTreeHeight = (scaleY, variantHeight) => scaleY * variantHeight;

/** The fill copy's place, as bucket() composes it, from the tree's own (placeOf's form). */
export function groveFillPlace({ x, y, z, yaw, scale: [sx, sy, sz] }, height, rule = groveRule()) {
  const [fx, fy, fz] = rule.fill.scale;
  return { x, y: y - height * rule.fill.drop, z, yaw: yaw + rule.fill.turn, scale: [sx * fx, sy * fy, sz * fz] };
}
