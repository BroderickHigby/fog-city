// The generic city as seen from the air (north-beach-air build). One object for city.js:
//   const air = createCityAir(shared);            // before the tile streamer: shader finishes
//   prepareBuildingGeometry(...) { ...; air.prepare(id, geometry, matrix, group, records); }
//   onUnload(group) { ...; air.unload(group); }
//   air.attach(streamer, { foliage, ground, roads, streetJson });   // after the streamer
//   air.update(camera); air.info(); air.dispose();
// Roofs: one mesh per tile (roof-detail.mjs), one draw call, its small items drawn only within
// NEAR_ITEMS_M of the camera (a draw range, no second draw). Parcels a landmark or a fitted
// front replaces are collapsed, as the streamer collapses their shells. On Medium and up the
// shell's own roofs of parapeted parcels become trays (roof-detail.mjs applyRoofTrays): their
// roof vertices' uv and spare flag bytes tell the building shader where the parapets are.
import * as THREE from 'three';
import { buildRoofsSteps, RoofBuffers, trayFor, applyRoofTrays } from './roof-detail.mjs';
import { installCityAir, installFarAir } from './shaders.js';
import { AIR_TREE_CLASSES, airTrees } from './trees.mjs';
import { foliagePlacements } from '../../src/render/street-trees.ts';
import { pageQuality } from '../load-time/quality.js';

/** Small roof items (vents, skylights, decks, solar, chimneys, tanks) show within this distance of the camera. */
export const NEAR_ITEMS_M = 420;
/** Tray roofs: off on Low (its roofs keep the plain finish and skip the parapet shade). */
export const TRAYS = pageQuality.level !== 'low';

function concat(a, b) {
  const g = new THREE.BufferGeometry();
  const nv = a.vertexCount;
  g.setAttribute('position', new THREE.Float32BufferAttribute([...a.pos, ...b.pos], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([...a.nrm, ...b.nrm], 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute([...a.col, ...b.col], 3));
  const idx = new Uint32Array(a.idx.length + b.idx.length);
  idx.set(a.idx, 0);
  for (let i = 0; i < b.idx.length; i++) idx[a.idx.length + i] = b.idx[i] + nv;
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Index ranges [first, count] of each parcel in a geometry; true when every index is equal (cut). */
function collapsed(index, first, count) {
  if (!index || count <= 0) return false;
  const v = index.getX(first);
  for (let i = first + 1; i < first + count; i++) if (index.getX(i) !== v) return false;
  return true;
}

export function createCityAir(shared) {
  const shaders = installCityAir(shared);
  const material = new THREE.MeshStandardMaterial({ name: 'fc:roof-detail', vertexColors: true, roughness: 0.86, metalness: 0 });
  const tiles = new Map(); // group -> { meshes: [{mesh, ranges, baseCount, total, cx, cz}] }
  const hidden = new Set();
  const trayCount = new Map(); // group -> tray roofs written into its shells
  let streamer = null, foliage = null, trees = 0, triangles = 0, nearShown = 0, trayRoofs = 0;
  let plant = null, records = null, replantAt = Infinity, clock = 0;

  function collapse(entry, ids) {
    const index = entry.mesh.geometry.getIndex();
    const arr = index.array;
    let touched = false;
    for (const [id, bi, bc, ni, nc] of entry.ranges) {
      if (!ids.has(id)) continue;
      for (const [first, count] of [[bi, bc], [entry.baseCount + ni, nc]]) {
        if (count <= 0) continue;
        const v = arr[first];
        for (let i = first; i < first + count; i++) arr[i] = v;
        touched = true;
      }
    }
    if (touched) index.needsUpdate = true;
  }

  const api = {
    shaders,
    /** Called by the streamer for each building geometry of a tile, after the other prepares. */
    prepare(tileId, geometry, matrix, group, records) {
      for (const _ of api.prepareSteps(tileId, geometry, matrix, group, records)) { /* at once */ }
    },
    /** prepare, a few parcels a step: a tile's roofs took 130 ms in one frame of a drive. */
    *prepareSteps(tileId, geometry, matrix, group, records) {
      const ranges = geometry?.userData?.fcBuildings;
      if (!Array.isArray(ranges) || !records || !group) return;
      const index = geometry.getIndex();
      const ids = new Set();
      for (const [id, first, count] of ranges) if (typeof id === 'string' && !collapsed(index, first, count)) ids.add(id);
      const list = [];
      for (const id of ids) { const r = records.get(id); if (r) list.push(r); }
      if (!list.length) return;
      const hiddenBefore = hidden.size;
      const { base, near, ranges: parcels } = yield* buildRoofsSteps(list, (id) => hidden.has(id));
      yield;
      if (TRAYS) {
        // A few dozen parcels a step (a dense tile's trays take ~25 ms at once).
        const byId = new Map(ranges.map((r) => [r[0], r]));
        for (let i = 0; i < list.length; i += 48) {
          const trays = new Map(), part = [];
          for (const b of list.slice(i, i + 48)) {
            const t = hidden.has(b.id) ? null : trayFor(b);
            if (t && byId.has(b.id)) { trays.set(b.id, t); part.push(byId.get(b.id)); }
          }
          const n = applyRoofTrays(geometry, matrix, part, trays);
          trayRoofs += n;
          trayCount.set(group, (trayCount.get(group) ?? 0) + n);
          yield;
        }
      }
      if (!base.idx.length && !near.idx.length) return;
      const g = concat(base, near ?? new RoofBuffers());
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, material);
      mesh.name = 'roof-detail';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // World-space vertices: undo the glb root's transform, as the street-span pieces do.
      if (matrix && !matrix.equals(new THREE.Matrix4())) { mesh.matrixAutoUpdate = false; mesh.matrix.copy(group.matrixWorld).invert(); }
      group.add(mesh);
      const entry = { mesh, ranges: parcels, baseCount: base.idx.length, total: base.idx.length + near.idx.length, cx: g.boundingSphere.center.x, cz: g.boundingSphere.center.z, r: g.boundingSphere.radius, tile: tileId };
      g.setDrawRange(0, entry.total);
      if (!tiles.has(group)) tiles.set(group, []);
      tiles.get(group).push(entry);
      // A parcel hidden while these steps ran missed the collapse that hiding does.
      if (hidden.size !== hiddenBefore) collapse(entry, hidden);
      triangles += entry.total / 3;
      if (records) replantAt = Math.min(replantAt, clock + 1.5);
    },
    unload(group) {
      trayRoofs -= trayCount.get(group) ?? 0;
      trayCount.delete(group);
      const list = tiles.get(group);
      if (!list) return;
      for (const e of list) { e.mesh.removeFromParent(); e.mesh.geometry.dispose(); triangles -= e.total / 3; }
      tiles.delete(group);
    },
    /** After the streamer exists: follow its hidden parcels, and plant the air-view trees. */
    attach(tileStreamer, { foliage: layer = null, ground = null, roads = null, streetJson = null, clearTreeSite } = {}) {
      streamer = tileStreamer;
      // Review pages (?perf) can read the counters: window.__fcCityAir.info().
      try { if (new URLSearchParams(globalThis.location?.search ?? '').has('perf')) globalThis.__fcCityAir = api; } catch { /* no page */ }
      for (const name of ['hideBuildings', 'hideFacadeDetails']) {
        const original = streamer?.[name];
        if (typeof original !== 'function') continue;
        streamer[name] = function (ids) {
          const list = [...ids];
          const fresh = new Set(list.filter((id) => !hidden.has(id)));
          for (const id of fresh) hidden.add(id);
          if (fresh.size) for (const entries of tiles.values()) for (const e of entries) collapse(e, fresh);
          return original.call(this, list);
        };
      }
      foliage = layer;
      if (foliage && typeof ground === 'function') {
        // Heights come from the drawn terrain, which fills in as tiles load: plant again after loads.
        plant = (existing) => {
          records ??= airTrees(roads, existing, clearTreeSite);
          const placements = foliagePlacements(records, AIR_TREE_CLASSES, ground);
          foliage.setPlacements('north-beach-air', placements);
          trees = placements.length;
          replantAt = Infinity;
        };
        const snapshot = typeof streetJson === 'function' ? Promise.resolve(streetJson('street-trees.json')).catch(() => null) : Promise.resolve(null);
        void snapshot.then((doc) => plant(Array.isArray(doc?.trees) ? doc.trees : [])).catch((err) => console.warn('[city-air] trees', err));
      }
    },
    /** Once per frame: small roof items only near the camera. */
    update(camera) {
      clock = performance.now() / 1000;
      if (plant && records && clock >= replantAt) plant();
      const p = camera?.position;
      if (!p) return;
      nearShown = 0;
      for (const entries of tiles.values()) for (const e of entries) {
        // Tile centre, not its edge: a 500 m tile's small items show only while the camera is over it.
        const near = Math.hypot(e.cx - p.x, e.cz - p.z, Math.max(0, p.y - 20)) < NEAR_ITEMS_M;
        e.mesh.geometry.setDrawRange(0, near ? e.total : e.baseCount);
        if (near) nearShown++;
      }
    },
    info() {
      let meshes = 0, parcels = 0;
      for (const entries of tiles.values()) for (const e of entries) { meshes++; parcels += e.ranges.length; }
      return { meshes, parcels, triangles: Math.round(triangles), nearTiles: nearShown, hidden: hidden.size, trees, trayRoofs, foliage: foliage?.info ?? null, shaders: shaders.length };
    },
    installFar(farMaterial) { return installFarAir(farMaterial); },
    dispose() {
      for (const group of [...tiles.keys()]) api.unload(group);
      foliage?.setPlacements?.('north-beach-air', []);
      material.dispose();
    },
  };
  return api;
}
