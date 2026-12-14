// Golden Gate Park's trees: the canopy samples of trees.json (the 2022 urban tree canopy survey),
// drawn as the game's proper trees instead of smooth lobes. The species, heights and crowns are
// ggp-ground/tree-plan.mjs: blue gum eucalyptus (the Panhandle's procedural tree), Monterey cypress
// and pine (the Alamo Square conifer models), and round and spreading broadleaf trees.
//
// Levels by distance from the eye: the full model within HERO_M, the light model (with a turned fill
// copy of the foliage inside FILL_M for a dense crown seen from below) within NEAR_M, the lightest
// model within MID_M, then two lit crown lobes and a trunk out to FAR_M and one lobe to EDGE_M. Every
// level is one instanced draw per species and variant, culled per instance and per pass
// (src/render/pass-cull.ts); trees cast shadows inside NEAR_M. The instances are rebucketed when the
// eye moves 8 m or a second passes. The dense groves get companion trees beside their samples
// (ggp-ground/grove-infill.json, baked off the paths and drives). The Concourse pollards (the bowl)
// and the Conservatory palms are drawn by their own modules.
import * as T from 'three';
import { cullInstances, passCullFor } from '../../src/render/pass-cull.ts';
import { leafLook, bendLeafNormals } from '../../src/render/leaf-look.ts';
import samples from './trees.json' with { type: 'json' };
import walks from '../ggp-ground/walks.json' with { type: 'json' };
import infill from '../ggp-ground/grove-infill.json' with { type: 'json' };
import { plantPark } from '../ggp-ground/tree-plan.mjs';
import { treeClear } from '../ggp-ground/site.mjs';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { readTreeGlb } from '../street-canopy/tree-crowns.js';
import { eucalyptus } from '../panhandle/eucalyptus.mjs';

export const HERO_M = 34, NEAR_M = 150, FILL_M = 90, MID_M = 560, FAR_M = 1250, EDGE_M = 2600;
/** Crown width over the model's own, per species: park-grown trees spread wider than the street-tree models. */
const SPREAD = { eucalyptus: 1.15, cypress: 1.3, pine: 1.2, round: 1.35, spreading: 1.3 };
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

export function createGroves(scene, groundFn, clearTreeSite) {
  const passCull = scene?.isScene ? passCullFor(scene) : null;
  const cull = (m) => { if (passCull) cullInstances(m, passCull); return m; };
  const root = new T.Group(); root.name = 'Golden Gate Park trees';
  scene.add(root);
  const trees = plantPark(samples, treeClear(parkDrives()), infill, clearTreeSite);
  const tiles = new Map();
  for (const t of trees) {
    const k = Math.floor(t.x / TILE) + ',' + Math.floor(t.z / TILE);
    if (!tiles.has(k)) tiles.set(k, { x: (Math.floor(t.x / TILE) + 0.5) * TILE, z: (Math.floor(t.z / TILE) + 0.5) * TILE, trees: [] });
    tiles.get(k).trees.push(t);
  }
  const info = { trees: trees.length, levels: [0, 0, 0, 0, 0], loaded: false };
  let models = null, far = null, lastEye = null, lastAt = 0;
  const ground = groundFn;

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
    for (const m of [near, edge, trunks]) { m.count = 0; m.name = 'Golden Gate Park far trees'; root.add(m); cull(m); }
    far = { near, edge, trunks };
  }

  // --- the models: loaded once, on first update near the park ---
  async function load() {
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
    const model = (name) => Promise.all(['', '_lod1', '_lod2'].map((l) => fetchTree(name + l)));
    const [cypress, pine, round, spreading] = await Promise.all(['conifer-cypress', 'conifer-pine', 'broadleaf-round', 'broadleaf-spreading'].map(model));
    // tree-leaves (2026-11-30): the shared leaf look (src/render/leaf-look.ts), as on the Panhandle
    const leafMat = (file, normal, tint, look = {}) => leafLook(new T.MeshStandardMaterial({ map: vegTex(file, true, false), normalMap: vegTex(normal, false, false), normalScale: new T.Vector2(0.45, 0.45), vertexColors: true, alphaTest: 0.42, side: T.DoubleSide, roughness: 0.9, color: tint }), look);
    const fills = new Map();
    const fillMat = (m) => { if (!fills.has(m)) fills.set(m, leafLook(new T.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, normalScale: m.normalScale, vertexColors: true, alphaTest: 0.42, side: T.DoubleSide, roughness: 0.95, color: m.color.clone().multiplyScalar(0.62) }), { through: 0.35, wrap: 0.3 })); return fills.get(m); };
    const barkMat = (file, normal) => new T.MeshStandardMaterial({ map: vegTex(file, true), normalMap: vegTex(normal, false), vertexColors: true, roughness: 0.95 });
    const fromGlb = (lods, leaf) => lods.map((l) => ({ bark: l.bark, leaves: l.leaves, barkMat: barkMat(l.images.bark.map, l.images.bark.normalMap), leafMat: leaf ?? leafMat(l.images.leaves.map, l.images.leaves.normalMap, 0xffffff) }));
    const geo = (o) => { const g = new T.BufferGeometry(); for (const k of ['position', 'normal', 'uv', 'color']) g.setAttribute(k, new T.BufferAttribute(o[k], k === 'uv' ? 2 : 3)); g.setIndex(new T.BufferAttribute(o.index, 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g; };
    const eucBark = barkMat('bark-plane.webp', 'bark-plane-normal.webp'), eucLeaf = leafMat('leaf-atlas-broadleaf.webp', 'leaf-atlas-broadleaf-normal.webp', 0xbfcaa6);
    const euc = [0, 1, 2].map((v) => ['hero', 'near', 'far'].map((lv) => { const e = eucalyptus(v, lv, 36); return { bark: geo(e.bark), leaves: bendLeafNormals(geo(e.leaves), { amount: 0.45, occlusion: 0.3 }), barkMat: eucBark, leafMat: eucLeaf }; }));
    const cyprLeaf = leafMat('leaf-atlas-conifer.webp', 'leaf-atlas-conifer-normal.webp', 0xb6c8a4, { through: 0.7 });
    const pineLeaf = leafMat('leaf-atlas-conifer.webp', 'leaf-atlas-conifer-normal.webp', 0xd0dcbc, { through: 0.7 });
    for (const lods of [cypress, pine, round, spreading]) lods.forEach((l, i) => bendLeafNormals(l.leaves, { amount: i < 2 ? 0.75 : 0.5, occlusion: i < 2 ? 0.42 : 0.2 }));
    const sets = { eucalyptus: euc, cypress: [fromGlb(cypress, cyprLeaf)], pine: [fromGlb(pine, pineLeaf)], round: [fromGlb(round)], spreading: [fromGlb(spreading)] };
    const cap = new Map();
    for (const t of trees) { const k = t.species + ':' + (t.seed % sets[t.species].length); cap.set(k, (cap.get(k) ?? 0) + 1); }
    models = {};
    for (const [sp, variants] of Object.entries(sets)) {
      models[sp] = variants.map((lods, v) => {
        const n = cap.get(sp + ':' + v) ?? 0;
        const box = new T.Box3().copy(lods[0].bark.boundingBox).union(lods[0].leaves.boundingBox);
        const variant = { height: box.max.y - Math.max(0, box.min.y), levels: [] };
        if (!n) return variant;
        variant.levels = lods.map((lod, level) => {
          const bark = new T.InstancedMesh(lod.bark, lod.barkMat, n), leaves = new T.InstancedMesh(lod.leaves, lod.leafMat, n);
          for (const m of [bark, leaves]) { m.count = 0; m.name = `Golden Gate Park tree ${sp}.${v} level ${level}`; m.castShadow = level < 2; root.add(m); cull(m); }
          let fill = null;
          if (sp !== 'eucalyptus' && level < 2) {
            fill = new T.InstancedMesh(lods[1].leaves, fillMat(lod.leafMat), n);
            fill.count = 0; fill.name = bark.name + ' fill'; root.add(fill); cull(fill);
          }
          return { bark, leaves, fill };
        });
        return variant;
      });
    }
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
    const counts = [0, 0, 0, 0, 0];
    if (models) for (const variants of Object.values(models)) for (const v of variants) for (const l of v.levels) { l.bark.count = 0; l.leaves.count = 0; if (l.fill) l.fill.count = 0; }
    far.near.count = 0; far.edge.count = 0; far.trunks.count = 0;
    for (const tile of tiles.values()) {
      const td = Math.hypot(tile.x - eye.x, tile.z - eye.z) - TILE * 0.71;
      if (Math.hypot(Math.max(0, td), eye.y - 80) > EDGE_M) continue;
      for (const t of tile.trees) {
        const y = ground(t.x, t.z), d = Math.hypot(t.x - eye.x, y + t.height * 0.4 - eye.y, t.z - eye.z);
        if (d > EDGE_M) continue;
        const level = d < HERO_M ? 0 : d < NEAR_M ? 1 : d < MID_M ? 2 : d < FAR_M ? 3 : 4;
        const variant = models?.[t.species][t.seed % models[t.species].length];
        if (level > 2 || !variant?.levels.length) { farTree(t, y, d); counts[Math.max(3, level)]++; continue; }
        const k = t.height / variant.height, w = k * SPREAD[t.species] * (0.9 + 0.2 * ((t.seed % 89) / 89));
        q.setFromAxisAngle(yAxis, (t.seed % 628) / 100);
        mtx.compose(pos.set(t.x, y - 0.15, t.z), q, scl.set(w, k, w));
        const m = variant.levels[level];
        const ta = ((t.seed * 7919) % 1000) / 1000, tl = 0.9 + 0.18 * (((t.seed * 104729) % 1000) / 1000);
        c.setRGB(tl * (0.94 + 0.12 * ta), tl, tl * (1.04 - 0.1 * ta)); // a small tint change for each tree
        m.leaves.setColorAt(m.leaves.count, c); if (m.fill) m.fill.setColorAt(m.fill.count, c);
        m.bark.setMatrixAt(m.bark.count++, mtx); m.leaves.setMatrixAt(m.leaves.count++, mtx);
        if (m.fill && d < FILL_M) {
          q.setFromAxisAngle(yAxis, (t.seed % 628) / 100 + 1.9);
          mtx.compose(pos.set(t.x, y - 0.15 - t.height * 0.05, t.z), q, scl.set(w * 0.84, k * 0.92, w * 0.84));
          m.fill.setMatrixAt(m.fill.count++, mtx);
        }
        counts[level]++;
      }
    }
    if (models) for (const variants of Object.values(models)) for (const v of variants) for (const l of v.levels) for (const m of [l.bark, l.leaves, l.fill]) if (m) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.visible = m.count > 0; }
    for (const m of [far.near, far.edge, far.trunks]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.visible = m.count > 0; }
    info.levels = counts;
  }
  let loading = false;
  return {
    group: root,
    update(eye) {
      const near = Math.hypot(Math.max(0, Math.abs(eye.x + 7770) - 2600), Math.max(0, Math.abs(eye.z - 2900) - 650)) < EDGE_M + 200;
      root.visible = near;
      if (!near) return;
      if (!models && !loading) { loading = true; load().catch((e) => console.warn('[golden-gate-park] trees', e)); }
      const now = performance.now();
      if (!lastEye || Math.hypot(eye.x - lastEye.x, eye.y - lastEye.y, eye.z - lastEye.z) > 8 || now - lastAt > 1000 || (models && !info.bucketedModels)) {
        lastEye = eye.clone(); lastAt = now; bucket(eye); if (models) info.bucketedModels = true;
      }
    },
    info: () => ({ ...info }),
  };
}
