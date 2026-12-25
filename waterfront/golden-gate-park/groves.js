// Golden Gate Park's trees: the canopy samples of trees.json (the 2022 urban tree canopy survey),
// drawn as the game's proper trees instead of smooth lobes. The species, heights and crowns are
// ggp-ground/tree-plan.mjs: blue gum eucalyptus (the Panhandle's procedural tree), Monterey cypress
// and pine (the Alamo Square conifer models), and round and spreading broadleaf trees.
//
// Levels by distance from the eye: the full model within HERO_M, the light model (with a turned fill
// copy of the foliage inside FILL_M, the thin conifers' always, for a dense crown seen from below) within NEAR_M, the lightest
// model within MID_M, then two lit crown lobes and a trunk out to FAR_M and one lobe to EDGE_M. A
// picture of the full model (landscape/tree-cards.js) stands for every tree beyond CARD_M (LOW_CARD_M on low
// quality, with smaller pictures), unless the eye looks steeply down on it. Every
// level is one instanced draw per species and variant, culled per instance and per pass
// (src/render/pass-cull.ts); trees cast shadows inside NEAR_M. The instances are rebucketed when the
// eye moves 8 m or a second passes, or when a level was drawn for the first time: until then its trees stand in the
// next simpler form as well (air-perf/hand-over.js), so a grove is never gone for a moment. The dense groves get companion trees beside their samples
// (ggp-ground/grove-infill.json, baked off the paths and drives). The Concourse pollards (the bowl)
// and the Conservatory palms are drawn by their own modules.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cullInstances, passCullFor } from '../../src/render/pass-cull.ts';
import { leafLook, leafGrade, bendLeafNormals } from '../../src/render/leaf-look.ts';
import samples from './trees.json' with { type: 'json' };
import walks from '../ggp-ground/walks.json' with { type: 'json' };
import infill from '../ggp-ground/grove-infill.json' with { type: 'json' };
import { groveSpread, plantPark } from '../ggp-ground/tree-plan.mjs';
import { treeClear } from '../ggp-ground/site.mjs';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { createStandIns } from '../air-perf/hand-over.js';
import { usedAt } from '../load-time/used-at.mjs';
import { readTreeGlb } from '../street-canopy/tree-crowns.js';
import { eucalyptus } from '../panhandle/eucalyptus.mjs';
import { createTreeCard, treeCardCamera, usesCard } from '../landscape/tree-cards.js';

export const HERO_M = 34, NEAR_M = 150, FILL_M = 90, CARD_M = 230, LOW_CARD_M = 120, MID_M = 560, FAR_M = 1250, EDGE_M = 2600;
const TILE = 400;
/** Far crown colour per species (sRGB), the mean of each model's lit foliage. */
const LOBE = {
  eucalyptus: { color: 0x5b6e4f, lobes: [[0.76, 0.14, 0.27, 0.17], [0.62, 0.18, 0.2, 0.13]] },
  cypress: { color: 0x3a5232, lobes: [[0.52, 0.05, 0.46, 0.32], [0.74, 0.1, 0.32, 0.2]] },
  pine: { color: 0x48603d, lobes: [[0.76, 0.05, 0.38, 0.16], [0.62, 0.15, 0.28, 0.13]] },
  round: { color: 0x4f6c3c, lobes: [[0.6, 0.05, 0.44, 0.34], [0.72, 0.14, 0.3, 0.22]] },
  spreading: { color: 0x527040, lobes: [[0.58, 0.05, 0.5, 0.28], [0.7, 0.16, 0.34, 0.2]] },
};

export function parkDrives() {
  return walks.drives.map((d) => {
    const xs = d.points.map((p) => p[0]), zs = d.points.map((p) => p[1]);
    return { ...d, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
  });
}

/**
 * A crown of loose clumps: each has its own tone, the upper ones are lighter, and the leaves turn some way to the sky, as
 * hanging leaves do. A blue gum seen from the side was one even, black shape in the evening.
 */
export function airy(geometry) {
  const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal'), c = geometry.getAttribute('color');
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox, hash = (a, b, d) => { const v = Math.sin(a * 127.1 + b * 311.7 + d * 74.7) * 43758.5453; return v - Math.floor(v); };
  // (a card is four corners: all take the tone of the clump at its middle)
  for (let i = 0; i + 3 < p.count; i += 4) {
    const mid = [0, 1, 2].map((k) => (p.getComponent(i, k) + p.getComponent(i + 1, k) + p.getComponent(i + 2, k) + p.getComponent(i + 3, k)) / 4);
    const up = (mid[1] - min.y) / (max.y - min.y), tone = (0.72 + 0.62 * hash(...mid.map((v) => Math.round(v / 2.2)))) * (0.8 + 0.45 * up);
    for (let k = i; k < i + 4; k++) {
      const x = n.getX(k), y = n.getY(k) + 0.55 + 0.35 * hash(i, 1, 2), z = n.getZ(k), l = Math.hypot(x, y, z) || 1;
      n.setXYZ(k, x / l, y / l, z / l); c.setXYZ(k, c.getX(k) * tone, c.getY(k) * tone, c.getZ(k) * tone);
    }
  }
  return geometry;
}

const TREE_NAMES = ['conifer-cypress', 'conifer-pine', 'broadleaf-round', 'broadleaf-spreading'], TREE_LEVELS = ['', '_lod1', '_lod2'];
/** The tree models, their materials and their cards: [{ bark, leaves, barkMat, leafMat }] by level, per species and variant. */
let modelsPromise = null;
function treeModels(low) { return modelsPromise ??= loadModels(low).catch((e) => { modelsPromise = null; throw e; }); }
async function loadModels(low) {
  const tex = new Map(), loader = new T.TextureLoader();
  const vegTex = (file, colour, repeat = true) => {
    if (!tex.has(file)) {
      const t = loader.load(CITY_ASSET_ROOT + 'textures/vegetation/' + file);
      t.flipY = false; t.colorSpace = colour ? T.SRGBColorSpace : T.NoColorSpace; t.anisotropy = 8;
      if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
      tex.set(file, t);
    }
    return tex.get(file);
  };
  const fetchTree = (name) => fetch(CITY_ASSET_ROOT + 'models/vegetation/' + name + '.glb').then((r) => { if (!r.ok) throw new Error(name + ' ' + r.status); return r.arrayBuffer(); }).then(readTreeGlb);
  const model = (name) => Promise.all(TREE_LEVELS.map((l) => fetchTree(name + l)));
  const [cypress, pine, round, spreading] = await Promise.all(TREE_NAMES.map(model));
  // tree-leaves (2026-11-30): the shared leaf look (src/render/leaf-look.ts), as on the Panhandle
  const leafMat = (file, normal, tint, look = {}) => leafLook(new T.MeshStandardMaterial({ map: vegTex(file, true, false), normalMap: vegTex(normal, false, false), normalScale: new T.Vector2(0.45, 0.45), vertexColors: true, alphaTest: 0.42, side: T.DoubleSide, roughness: 0.9, color: tint }), { grade: leafGrade(file), comb: low ? '' : file.includes('conifer') ? 'needles' : 'leaves', sky: 3, wrap: 0.9, ...look });
  const fills = new Map();
  const fillMat = (m) => { if (!fills.has(m)) fills.set(m, leafLook(new T.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, normalScale: m.normalScale, vertexColors: true, alphaTest: 0.42, side: T.DoubleSide, roughness: 0.95, color: m.color.clone().multiplyScalar(0.72) }), { through: 0.6, wrap: 0.6, sky: 3, grade: m.userData.fcLeafGrade })); return fills.get(m); };
  const barkMat = (file, normal) => new T.MeshStandardMaterial({ map: vegTex(file, true), normalMap: vegTex(normal, false), vertexColors: true, roughness: 0.95 });
  const fromGlb = (lods, leaf) => lods.map((l) => ({ bark: l.bark, leaves: l.leaves, barkMat: barkMat(l.images.bark.map, l.images.bark.normalMap), leafMat: leaf ?? leafMat(l.images.leaves.map, l.images.leaves.normalMap, 0xffffff) }));
  const geo = (o) => { const g = new T.BufferGeometry(); for (const k of ['position', 'normal', 'uv', 'color']) g.setAttribute(k, new T.BufferAttribute(o[k], k === 'uv' ? 2 : 3)); g.setIndex(new T.BufferAttribute(o.index, 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g; };
  const eucBark = barkMat('bark-plane.webp', 'bark-plane-normal.webp'), eucLeaf = leafMat('leaf-atlas-broadleaf.webp', 'leaf-atlas-broadleaf-normal.webp', 0xdde6cc, { sky: 4.4 }); // (blue gum leaves are pale and grey-green; darker, a whole crown was one black shape in the evening)
  const euc = [0, 1, 2].map((v) => ['hero', 'near', 'far'].map((lv) => { const e = eucalyptus(v, lv, 36); return { bark: geo(e.bark), leaves: airy(bendLeafNormals(geo(e.leaves), { amount: 0.6, occlusion: 0.24 })), barkMat: eucBark, leafMat: eucLeaf }; }));
  const cyprLeaf = leafMat('leaf-atlas-conifer.webp', 'leaf-atlas-conifer-normal.webp', 0xb6c8a4, { through: 1.1, sky: 4.4 });
  const pineLeaf = leafMat('leaf-atlas-conifer.webp', 'leaf-atlas-conifer-normal.webp', 0xd0dcbc, { through: 1.1, sky: 4.4 });
  for (const lods of [cypress, pine, round, spreading]) lods.forEach((l, i) => bendLeafNormals(l.leaves, { amount: i < 2 ? 0.75 : 0.5, occlusion: i < 2 ? 0.42 : 0.2 }));
  // The lightest conifers are a few flat sprays with sky between them, a stack of plates from afar: a turned, smaller and
  // darker copy of the sprays fills the gaps (a few hundred triangles, in the same draw).
  for (const lods of [cypress, pine]) {
    const l = lods.at(-1), h = l.leaves.boundingBox.max.y, dark = l.leaves.clone(), c = dark.getAttribute('color');
    for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * 0.72, c.getY(i) * 0.72, c.getZ(i) * 0.72);
    dark.applyMatrix4(new T.Matrix4().compose(new T.Vector3(0, -h * 0.045, 0), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), 1.9), new T.Vector3(0.88, 0.97, 0.88)));
    l.leaves = mergeGeometries([l.leaves, dark]); l.leaves.computeBoundingBox(); l.leaves.computeBoundingSphere(); l.leaves.userData.fcLeafBent = true;
  }
  const sets = { eucalyptus: euc, cypress: [fromGlb(cypress, cyprLeaf)], pine: [fromGlb(pine, pineLeaf)], round: [fromGlb(round)], spreading: [fromGlb(spreading)] };
  const cards = new Map();
  /** The picture of the full model, with its darker inner foliage as the near levels have it. */
  const cardOf = (sp, v, height, low) => {
    const key = sp + v;
    if (!cards.has(key)) {
      const [full, light] = sets[sp][v], parts = [{ geometry: full.bark, material: full.barkMat, shade: 0.6 }, { geometry: full.leaves, material: full.leafMat }];
      if (sp !== 'eucalyptus') parts.push({ geometry: light.leaves.clone().applyMatrix4(new T.Matrix4().compose(new T.Vector3(0, -height * 0.05, 0), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), 1.9), new T.Vector3(0.84, 0.92, 0.84))), material: fillMat(full.leafMat) });
      cards.set(key, createTreeCard(parts, { name: `forest ${sp}.${v}`, size: low ? 96 : 192, tone: 1, look: { through: 1, wrap: 0.5, sky: sp === 'cypress' || sp === 'pine' ? 4.4 : 3 } }));
    }
    return cards.get(key);
  };
  return { sets, fillMat, cardOf };
}

/** The trees of Golden Gate Park. */
export function createGroves(scene, groundFn, clearTreeSite, { low = false } = {}) {
  return createForest(scene, groundFn, plantPark(samples, treeClear(parkDrives()), infill, clearTreeSite), { name: 'Golden Gate Park', center: [-7770, 2900], half: [2600, 650], low });
}

/**
 * A forest: trees [{ x, z, species, height, seed }] in the rectangle center +- half, drawn out to `edge` metres.
 * Forests share their models, materials and cards.
 */
export function createForest(scene, groundFn, trees, { name, center, half, low = false, edge: edgeM = EDGE_M }) {
  const passCull = scene?.isScene ? passCullFor(scene) : null;
  const cull = (m) => { if (passCull) cullInstances(m, passCull); return m; };
  const root = new T.Group(); root.name = name + ' trees';
  scene.add(root);
  const tiles = new Map();
  for (const t of trees) {
    const k = Math.floor(t.x / TILE) + ',' + Math.floor(t.z / TILE);
    if (!tiles.has(k)) tiles.set(k, { x: (Math.floor(t.x / TILE) + 0.5) * TILE, z: (Math.floor(t.z / TILE) + 0.5) * TILE, trees: [] });
    tiles.get(k).trees.push(t);
  }
  const info = { trees: trees.length, levels: [0, 0, 0, 0, 0], loaded: false };
  let models = null, far = null, lastEye = null, lastAt = 0;
  const standsIn = createStandIns(() => { lastEye = null; });
  // Heights are kept, and one in eight is read again at each sort: tiles that load later correct the ground.
  let sorts = 0;
  trees.forEach((t, i) => { t.slot = i; });
  const poses = new Float32Array(trees.length * 16), tints = new Float32Array(trees.length * 3), poseY = new Float64Array(trees.length).fill(NaN);
  const ground = (t) => (t.y === undefined || t.slot % 8 === sorts % 8 ? (t.y = groundFn(t.x, t.z)) : t.y);

  // --- far crowns: lit lobes and a trunk, built at once so the park reads from the air at start ---
  {
    const lobe = (detail) => {
      const g = new T.IcosahedronGeometry(1, detail), p = g.getAttribute('position'), shade = [];
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), v = 0.95 + 0.07 * Math.sin(x * 9 + z * 13) * Math.cos(y * 11);
        p.setXYZ(i, x * v, y * (0.96 + 0.04 * Math.sin(18 * z)), z * v);
        const s = 0.7 + 0.32 * (y * 0.5 + 0.5) + 0.05 * Math.sin(x * 17 + y * 7); shade.push(s, s, s);
      }
      g.setAttribute('color', new T.Float32BufferAttribute(shade, 3)); g.computeVertexNormals();
      return g;
    };
    const leaf = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    const near = new T.InstancedMesh(lobe(1), leaf, trees.length * 2), edge = new T.InstancedMesh(lobe(0), leaf, trees.length);
    const trunks = new T.InstancedMesh(new T.CylinderGeometry(0.6, 1, 1, 5, 1, true).translate(0, 0.5, 0), new T.MeshStandardMaterial({ color: 0x7a6a58, roughness: 1 }), trees.length);
    for (const m of [near, edge, trunks]) { m.count = 0; m.name = name + ' far trees'; root.add(m); cull(m); }
    far = { near, edge, trunks };
  }

  // --- the models: loaded once for all forests, on the first update near one ---
  async function load(eye) {
    // (the start does not wait for the models of a forest miles away)
    let nearest = Infinity;
    for (const t of trees) nearest = Math.min(nearest, Math.hypot(t.x - eye.x, t.z - eye.z));
    usedAt(TREE_NAMES.flatMap((n) => TREE_LEVELS.map((l) => `models/vegetation/${n}${l}.glb`)), nearest);
    const { sets, fillMat, cardOf } = await treeModels(low);
    // Room for each model: all its trees as pictures, but only the most that can stand within MID_M as solid trees.
    const cap = new Map(), solid = new Map(), reach = Math.ceil(MID_M / TILE);
    const kind = (t) => t.species + ':' + (t.seed % sets[t.species].length);
    for (const t of trees) cap.set(kind(t), (cap.get(kind(t)) ?? 0) + 1);
    const tileKinds = new Map([...tiles].map(([k, tile]) => { const m = new Map(); for (const t of tile.trees) m.set(kind(t), (m.get(kind(t)) ?? 0) + 1); return [k, m]; }));
    const keys = [...tiles.keys()].map((k) => k.split(',').map(Number));
    const [x0, x1, z0, z1] = [Math.min(...keys.map((k) => k[0])), Math.max(...keys.map((k) => k[0])), Math.min(...keys.map((k) => k[1])), Math.max(...keys.map((k) => k[1]))];
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const sum = new Map();
      for (let p = -reach; p <= reach; p++) for (let q = -reach; q <= reach; q++) for (const [k, n] of tileKinds.get((i + p) + ',' + (j + q)) ?? []) sum.set(k, (sum.get(k) ?? 0) + n);
      for (const [k, n] of sum) solid.set(k, Math.max(solid.get(k) ?? 0, n));
    }
    models = {};
    for (const [sp, variants] of Object.entries(sets)) {
      models[sp] = variants.map((lods, v) => {
        const n = cap.get(sp + ':' + v) ?? 0, near = solid.get(sp + ':' + v) ?? 0;
        const box = new T.Box3().copy(lods[0].bark.boundingBox).union(lods[0].leaves.boundingBox);
        const variant = { height: box.max.y - Math.max(0, box.min.y), levels: [] };
        if (!n) return variant;
        variant.levels = lods.map((lod, level) => {
          const bark = new T.InstancedMesh(lod.bark, lod.barkMat, near), leaves = new T.InstancedMesh(lod.leaves, lod.leafMat, near);
          for (const m of [bark, leaves]) { m.count = 0; m.name = `${name} tree ${sp}.${v} level ${level}`; m.castShadow = level < 2; root.add(m); cull(m); }
          let fill = null;
          if (sp !== 'eucalyptus' && level < 2) {
            fill = new T.InstancedMesh(lods[1].leaves, fillMat(lod.leafMat), near);
            fill.count = 0; fill.name = bark.name + ' fill'; root.add(fill); cull(fill);
          }
          return { bark, leaves, fill };
        });
        {
          variant.card = cardOf(sp, v, variant.height, low);
          const m = variant.cardMesh = new T.InstancedMesh(variant.card.geometry, variant.card.material, n);
          m.instanceColor = new T.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
          m.count = 0; m.visible = false; m.name = `${name} tree ${sp}.${v} card`; root.add(m); cull(m);
        }
        return variant;
      });
    }
    root.add(treeCardCamera(() => { lastEye = null; }));
    info.loaded = true; lastEye = null;
  }

  const mtx = new T.Matrix4(), q = new T.Quaternion(), pos = new T.Vector3(), scl = new T.Vector3(), yAxis = new T.Vector3(0, 1, 0), c = new T.Color();
  function farTree(t, y, d) {
    const { near, edge, trunks } = far, spec = LOBE[t.species], h = t.height, k = 0.9 + 0.2 * ((t.seed % 97) / 97);
    if (d < FAR_M) {
      mtx.compose(pos.set(t.x, y - 0.2, t.z), q.identity(), scl.set(h * 0.02, h * (t.species === 'eucalyptus' ? 0.62 : 0.5), h * 0.02));
      trunks.setMatrixAt(trunks.count++, mtx);
      spec.lobes.forEach(([hy, off, w, dd], j) => {
        const a = (t.seed % 360) * 0.0175 + j * 2.3;
        mtx.compose(pos.set(t.x + Math.cos(a) * off * h, y + hy * h, t.z + Math.sin(a) * off * h), q.setFromAxisAngle(yAxis, a), scl.set(w * h * k, dd * h, w * h * k * 0.9));
        near.setMatrixAt(near.count, mtx);
        near.setColorAt(near.count++, c.setHex(spec.color).multiplyScalar(0.92 + ((t.seed >> 3) % 17) / 100 + j * 0.04));
      });
    } else {
      const [hy, , w, dd] = spec.lobes[0];
      mtx.compose(pos.set(t.x, y + hy * h * 0.95, t.z), q.setFromAxisAngle(yAxis, t.seed % 6), scl.set(w * h * 1.15, dd * h * 1.25, w * h * 1.1));
      edge.setMatrixAt(edge.count, mtx);
      edge.setColorAt(edge.count++, c.setHex(spec.color).multiplyScalar(0.94 + ((t.seed >> 3) % 17) / 100));
    }
  }
  function bucket(eye) {
    const counts = [0, 0, 0, 0, 0], cardM = low ? LOW_CARD_M : CARD_M; sorts++;
    if (models) for (const variants of Object.values(models)) for (const v of variants) for (const l of v.levels) { l.bark.count = 0; l.leaves.count = 0; if (l.fill) l.fill.count = 0; }
    const cards = []; let carded = 0;
    if (models) for (const variants of Object.values(models)) for (const v of variants) if (v.cardMesh) { v.cardMesh.count = 0; cards.push(v.cardMesh); }
    far.near.count = 0; far.edge.count = 0; far.trunks.count = 0;
    for (const tile of tiles.values()) {
      const td = Math.hypot(tile.x - eye.x, tile.z - eye.z) - TILE * 0.71;
      if (Math.hypot(Math.max(0, td), eye.y - 80) > edgeM) continue;
      for (const t of tile.trees) {
        const y = ground(t), d = Math.hypot(t.x - eye.x, y + t.height * 0.4 - eye.y, t.z - eye.z);
        if (d > edgeM) continue;
        const level = d < HERO_M ? 0 : d < NEAR_M ? 1 : d < MID_M ? 2 : d < FAR_M ? 3 : 4;
        const variant = models?.[t.species][t.seed % models[t.species].length];
        const card = d > cardM && variant?.card?.ready() && usesCard(eye.y, y, t.height, Math.hypot(t.x - eye.x, t.z - eye.z));
        if (!card && (level > 2 || !variant?.levels.length)) { farTree(t, y, d); counts[Math.max(3, level)]++; continue; }
        const k = t.height / variant.height, w = k * groveSpread(t), at = t.slot * 16;
        if (poseY[t.slot] !== y) { // (a tree is posed once: thousands are sorted each time)
          poseY[t.slot] = y;
          mtx.compose(pos.set(t.x, y - 0.15, t.z), q.setFromAxisAngle(yAxis, (t.seed % 628) / 100), scl.set(w, k, w)).toArray(poses, at);
          const ta = ((t.seed * 7919) % 1000) / 1000, tl = 0.9 + 0.18 * (((t.seed * 104729) % 1000) / 1000);
          c.setRGB(tl * (0.94 + 0.12 * ta), tl, tl * (1.04 - 0.1 * ta)).toArray(tints, t.slot * 3); // a small tint change for each tree
        }
        c.fromArray(tints, t.slot * 3);
        if (card) carded++;
        // (a model that was never on the screen has the next simpler one under it, until it was drawn: air-perf/hand-over.js)
        let form = card ? 3 : level;
        for (; form < 3; form++) {
          const m = variant.levels[form];
          mtx.fromArray(poses, at);
          m.leaves.setColorAt(m.leaves.count, c); if (m.fill) m.fill.setColorAt(m.fill.count, c);
          m.bark.setMatrixAt(m.bark.count++, mtx); m.leaves.setMatrixAt(m.leaves.count++, mtx);
          if (m.fill && d < (t.species === 'cypress' || t.species === 'pine' ? NEAR_M : FILL_M)) {
            q.setFromAxisAngle(yAxis, (t.seed % 628) / 100 + 1.9);
            mtx.compose(pos.set(t.x, y - 0.15 - t.height * 0.05, t.z), q, scl.set(w * 0.84, k * 0.92, w * 0.84));
            m.fill.setMatrixAt(m.fill.count++, mtx);
          }
          if (!standsIn(m.bark, m.leaves)) break;
        }
        if (form === 3 && variant.card?.ready()) {
          const m = variant.cardMesh;
          mtx.fromArray(poses, at);
          m.setColorAt(m.count, c); m.setMatrixAt(m.count++, mtx);
          if (standsIn(m)) farTree(t, y, d);
        } else if (form === 3) farTree(t, y, d);
        counts[level]++;
      }
    }
    if (models) for (const variants of Object.values(models)) for (const v of variants) for (const l of v.levels) for (const m of [l.bark, l.leaves, l.fill]) if (m) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.visible = m.count > 0; }
    for (const m of [far.near, far.edge, far.trunks]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.visible = m.count > 0; }
    for (const m of cards) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; m.visible = m.count > 0; }
    info.levels = counts; info.cards = carded;
  }
  let loading = false;
  return {
    group: root,
    update(eye) {
      const near = Math.hypot(Math.max(0, Math.abs(eye.x - center[0]) - half[0]), Math.max(0, Math.abs(eye.z - center[1]) - half[1])) < edgeM + 200;
      root.visible = near;
      if (!near) return;
      if (!models && !loading) { loading = true; load(eye).catch((e) => console.warn('[forest]', name, e)); }
      const now = performance.now();
      if (!lastEye || Math.hypot(eye.x - lastEye.x, eye.y - lastEye.y, eye.z - lastEye.z) > 8 || now - lastAt > 1000 || (models && !info.bucketedModels)) {
        lastEye = eye.clone(); lastAt = now; bucket(eye); if (models) info.bucketedModels = true;
      }
    },
    info: () => ({ ...info }),
  };
}
