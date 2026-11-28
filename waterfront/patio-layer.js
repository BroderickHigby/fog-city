import {terraceTables,hillstoneShop} from './businesses/hillstone/site.mjs';
// Sidewalk patios in front of real cafes, bakeries, restaurants and bars (the patio kit,
// public/models/patio/). The plan is patio-placements.mjs on storefronts.json; this file draws it.
//
// A placement shows only when its kerb-side probes (past the patio by the 1.5 m clear path and the kerb
// zone) are on sidewalk stone (`sidewalk(x, z)` gives the stone top or null) at nearly one height: that
// keeps the clear path, and keeps pieces off roads and driveway cuts. Probes are checked again as curb chunks stream in. Each piece sits on the stone top.
// Instancing: each mesh of a GLB is one InstancedMesh. LOD1 beyond PATIO_LOD_M, hidden beyond PATIO_HIDE_M.
// A model loads only once a placement of that kind is within PATIO_HIDE_M.
// Lamps: materials named light_* glow; setWeather(lamps, weather) raises them at night and dusk.
//
// main.js: const patio = createPatioLayer(scene, {roads, streetJson, sidewalk, assetRoot, shadows});
//          patio.update(camera.position) once a frame. ?patio=0 turns it off.
import * as T from 'three';
import { createGltfLoader } from '../src/render/gltf-loader.ts';
import { CURB_HEIGHT } from './curbs.mjs';
import { planPatios, PATIO_LOD_M, PATIO_HIDE_M } from './patio-placements.mjs';

const LAMP_DAY = 0.4, LAMP_NIGHT = 3.2;

async function modelParts(loader, url) {
  const gltf = await loader.loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  gltf.scene.traverse((node) => {
    if (!node.isMesh || node.isSkinnedMesh) return;
    if (node.name === 'contact' || node.userData?.contactShadow) return;
    const all = [].concat(node.material);
    parts.push({ geometry: node.geometry.clone().applyMatrix4(node.matrixWorld), material: node.material, cast: !all.some((m) => m.transparent), lamps: all.filter((m) => /^light_/.test(String(m.name))) });
  });
  if (!parts.length) throw Error('no meshes in ' + url);
  return parts;
}

export function createPatioLayer(scene, { roads, streetJson, sidewalk, assetRoot = '', shadows = true } = {}) {
  const group = new T.Group();
  group.name = 'patio';
  scene.add(group);
  const loader = createGltfLoader();
  const base = new URL(assetRoot + 'models/patio/', location.href);
  let plan = [], kit = null, disposed = false, dirty = true, frame = 0, lampOn = false;
  const placed = new Map();          // key -> y once its probes pass, false while they fail
  const models = new Map();          // kind -> {near: InstancedMesh[], far: InstancedMesh[]} once loaded, or 'loading' / 'failed'
  const lamps = new Set();
  const last = new T.Vector3(Infinity, 0, Infinity);
  const matrix = new T.Matrix4(), rotation = new T.Quaternion(), up = new T.Vector3(0, 1, 0), one = new T.Vector3(1, 1, 1), at = new T.Vector3();

  Promise.all([
    fetch(base.href + 'patio.json').then((r) => (r.ok ? r.json() : null)),
    streetJson('storefronts.json'),
    streetJson('muni.json').catch(() => ({ stops: [] })),
  ]).then(([doc, shops, muni]) => {
    if (!doc || disposed) return;
    kit = doc;
    plan = planPatios({ storefronts: (shops?.storefronts ?? []).filter(shop=>shop.id!==hillstoneShop), roads, kit, stops: muni?.stops ?? [] }).concat(terraceTables);
    dirty = true;
  }).catch((error) => console.warn('patio: no plan (' + error.message + ')'));

  function meshesFor(parts, far) {
    return parts.map(({ geometry, material, cast }, i) => {
      const mesh = new T.InstancedMesh(geometry, material, 16);
      mesh.name = 'patio-' + (far ? 'lod1-' : '') + i;
      mesh.count = 0;
      mesh.castShadow = shadows && cast && !far;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    });
  }

  function load(kind) {
    const entry = [...kit.items, ...kit.groups].find((e) => e.id === kind);
    models.set(kind, 'loading');
    Promise.all([modelParts(loader, base.href + entry.file), modelParts(loader, base.href + entry.lod1)])
      .then(([near, far]) => {
        if (disposed) return;
        for (const part of [...near, ...far]) for (const m of part.lamps) { lamps.add(m); m.userData.patioLamp = m.emissiveIntensity || 1; }
        setLamps();
        models.set(kind, { near: meshesFor(near, false), far: meshesFor(far, true) });
        dirty = true;
      })
      .catch((error) => { models.set(kind, 'failed'); console.warn('patio: ' + kind + ' did not load (' + error.message + ')'); });
  }

  function setLamps() {
    for (const m of lamps) m.emissiveIntensity = lampOn ? LAMP_NIGHT : Math.min(m.userData.patioLamp, LAMP_DAY);
  }

  // Sidewalk probe: every probe on stone, within 0.35 m of the centre's stone top.
  function level(p) {
    if (p.floorY !== undefined) return p.floorY;
    if (p.lane) {
      const y = sidewalk(p.level.x, p.level.z);
      return y == null ? false : y - CURB_HEIGHT;
    }
    // probes: 0-2 along the patio, 3-5 past it by the clear path and kerb zone. The curb strip may stop
    // short of the wall, so the patio row may be off the strip; the kerb-side row must be on stone.
    const ys = p.probes.map((q) => sidewalk(q.x, q.z)), kerb = ys.slice(3);
    if (kerb.some((y) => y == null)) return false;
    const y = kerb[1];
    return ys.every((v) => v == null || Math.abs(v - y) < 0.35) ? y : false;
  }

  function write(position) {
    const lists = new Map();
    for (const p of plan) {
      const d2 = (p.x - position.x) ** 2 + (p.z - position.z) ** 2;
      if (d2 > PATIO_HIDE_M ** 2) continue;
      if (!placed.has(p.key) || placed.get(p.key) === false) { placed.set(p.key, level(p)); }
      const y = placed.get(p.key);
      if (y === false) continue;
      if (!models.has(p.kind)) load(p.kind);
      const set = lists.get(p.kind) ?? { near: [], far: [] };
      (d2 < PATIO_LOD_M ** 2 ? set.near : set.far).push({ ...p, y });
      lists.set(p.kind, set);
    }
    for (const [kind, model] of models) {
      if (typeof model === 'string') continue;
      const set = lists.get(kind) ?? { near: [], far: [] };
      for (const lod of ['near', 'far']) model[lod].forEach((mesh, i) => {
        let target = mesh;
        const list = set[lod];
        if (list.length > mesh.instanceMatrix.count) {
          target = new T.InstancedMesh(mesh.geometry, mesh.material, list.length + 8);
          target.name = mesh.name; target.castShadow = mesh.castShadow; target.receiveShadow = true;
          group.remove(mesh); mesh.dispose(); group.add(target); model[lod][i] = target;
        }
        list.forEach((item, n) => {
          rotation.setFromAxisAngle(up, item.yaw);
          target.setMatrixAt(n, matrix.compose(at.set(item.x, item.y, item.z), rotation, one));
        });
        target.count = list.length;
        target.instanceMatrix.needsUpdate = true;
        target.computeBoundingSphere();
      });
    }
    last.copy(position);
    dirty = false;
  }

  return {
    group,
    update(position) {
      if (disposed || !plan.length) return;
      // Failed probes are checked again on each write: curb chunks stream in as the camera moves.
      if (frame++ % 60 === 0) dirty = true;
      if (dirty || (position.x - last.x) ** 2 + (position.z - last.z) ** 2 > 16) write(position);
    },
    setWeather(lampsMode, weather) {
      lampOn = lampsMode === 'dusk' || weather === 'dusk' || weather === 'night';
      setLamps();
    },
    stats() {
      const shown = [...placed.values()].filter((y) => y !== false).length;
      const drawn = {};
      for (const [kind, model] of models) drawn[kind] = typeof model === 'string' ? model : model.near[0].count + model.far[0].count;
      const probes = plan.filter((p) => placed.has(p.key)).map((p) => ({ kind: p.kind, x: Math.round(p.x), z: Math.round(p.z), y: placed.get(p.key), stone: (p.lane ? [p.level] : p.probes).map((q) => sidewalk(q.x, q.z)) }));
      return { planned: plan.length, onSidewalk: shown, checked: placed.size, drawn, lampOn, probes };
    },
    items: () => plan,
    dispose() {
      disposed = true;
      for (const model of models.values()) if (typeof model !== 'string') for (const mesh of [...model.near, ...model.far]) mesh.dispose();
      scene.remove(group);
    },
  };
}
