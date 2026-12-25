// Sidewalk patios in front of real cafes, bakeries, restaurants and bars (the patio kit,
// public/models/patio/). The plan is patio-placements.mjs on storefronts.json, made ahead (patio-plan.mjs); this file draws it.
//
// A placement shows only when its kerb-side probes (past the patio by the 1.5 m clear path and the kerb
// zone) are on sidewalk stone (`sidewalk(x, z)` gives the stone top or null) at nearly one height: that
// keeps the clear path, and keeps pieces off roads and driveway cuts. Probes are checked again as curb chunks stream in. Each piece sits on the stone top.
// Instancing: each mesh of a GLB is one InstancedMesh. LOD1 beyond PATIO_LOD_M, hidden beyond PATIO_HIDE_M.
// A model loads only once a placement of that kind is within PATIO_HIDE_M.
// Lamps: materials named light_* glow; setWeather(lamps, weather) raises them at night and dusk.
//
// main.js: const patio = createPatioLayer(scene, {sidewalk, assetRoot, shadows});
//          patio.update(camera.position) once a frame. ?patio=0 turns it off.
import * as T from 'three';
import { knockedMatrix } from './knockables/pose.js';
import { splitPieces } from './knockables/pieces.mjs';
import { createPieceView, pieceMesh } from './knockables/piece-view.js';
import { weightOf } from './knockables/weights.mjs';
import { createGltfLoader } from '../src/render/gltf-loader.ts';
import { CURB_HEIGHT } from './curbs.mjs';
import { PATIO_LOD_M, PATIO_HIDE_M } from './patio-placements.mjs';
import PLAN from './patio-plan.json';

const LAMP_DAY = 0.4, LAMP_NIGHT = 3.2, TOWN_MS = 12_000;

/** A shape's corners as plain x, y, z numbers (the packed files store them as short integers, some interleaved). */
function plain(attribute) {
  const out = new Float32Array(attribute.count * 3);
  for (let i = 0; i < attribute.count; i++) { out[i * 3] = attribute.getX(i); out[i * 3 + 1] = attribute.getY(i); out[i * 3 + 2] = attribute.getZ(i); }
  return out;
}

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

export function createPatioLayer(scene, { sidewalk, blocked = null, assetRoot = '', shadows = true, knocks = null } = {}) {
  const group = new T.Group();
  group.name = 'patio';
  scene.add(group);
  const loader = createGltfLoader();
  const base = new URL(assetRoot + 'models/patio/', location.href);
  let plan = [], kit = null, disposed = false, dirty = true, frame = 0, lampOn = false, seen = 0;
  const placed = new Map();          // key -> y once its probes pass, false while they fail
  const models = new Map();          // kind -> {near: InstancedMesh[], far: InstancedMesh[]} once loaded, or 'loading' / 'failed'
  const lamps = new Set();
  const last = new T.Vector3(Infinity, 0, Infinity);
  const matrix = new T.Matrix4(), rotation = new T.Quaternion(), up = new T.Vector3(0, 1, 0), one = new T.Vector3(1, 1, 1), at = new T.Vector3();

  fetch(base.href + 'patio.json').then((r) => (r.ok ? r.json() : null)).then((doc) => {
    if (!doc || disposed) return;
    kit = doc;
    plan = PLAN;
    dirty = true;
  }).catch((error) => console.warn('patio: no plan (' + error.message + ')'));

  // The other shopping streets are a file of their own. It comes TOWN_MS after the first frame, behind the start's own files.
  let first = 0, town = false;
  function townTables() {
    first ||= performance.now();
    if (town || !kit || performance.now() - first < TOWN_MS) return;
    town = true;
    import('./patio-plan-town.json').then((more) => { if (!disposed) { plan = PLAN.concat(more.default); dirty = true; } },
      (error) => console.warn('patio: no tables on the other streets (' + error.message + ')'));
  }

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
        findPieces(kind, near);
        models.set(kind, { near: meshesFor(near, false), far: meshesFor(far, true) });
        dirty = true;
      })
      .catch((error) => { models.set(kind, 'failed'); console.warn('patio: ' + kind + ' did not load (' + error.message + ')'); });
  }

  function setLamps() {
    for (const m of lamps) m.emissiveIntensity = lampOn ? LAMP_NIGHT : Math.min(m.userData.patioLamp, LAMP_DAY);
  }

  // A neighbour's facade can stand proud of the shop's own wall: a set there would sit inside it.
  // Small circles along the patio's centre line (about depth / 2 out from the shop's own facade, so
  // the shop's own collider does not count) must hit no building.
  let walled = 0;
  function inWall(p) {
    if (!blocked) return false;
    const tx = Math.cos(-p.yaw), tz = Math.sin(-p.yaw), r = 0.15;
    const n = Math.max(1, Math.ceil((p.width - 2 * r) / 0.4));
    for (let i = 0; i <= n; i++) {
      const a = -p.width / 2 + r + ((p.width - 2 * r) * i) / n;
      if (blocked(p.x + tx * a, p.z + tz * a, r)) return true;
    }
    return false;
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
    if (inWall(p)) { walled++; return false; }
    const y = kerb[1];
    return ys.every((v) => v == null || Math.abs(v - y) < 0.35) ? y : false;
  }

  // The car knocks patio furniture over (knockables/knocks.mjs). A single set moves as one; a group (a row of
  // tables, a bar corner) comes apart into the tables, chairs and heaters it is modeled from. Its pieces are
  // found once, when its model lands (pieces.mjs), and drawn on their own only after a car has struck one.
  const pieces = new Map(); // kind -> [{ box, size, kg, cx, cz, triangles }] for a group that comes apart
  const loosened = createPieceView(group, 'patio-loose');
  const broken = new Set(); // keys of the placements drawn piece by piece
  function findPieces(kind, near) {
    if (!knocks || !/^group-/.test(kind) || kind === 'group-parklet-umbrellas') return;
    const found = splitPieces(near.map(({ geometry }) => ({ position: plain(geometry.attributes.position), index: geometry.index?.array ?? null })));
    if (found.length < 2) return;
    pieces.set(kind, found.map(({ box, share, triangles }) => ({
      box, triangles, size: [box[3] - box[0], box[4] - box[1], box[5] - box[2]], cx: (box[0] + box[3]) / 2, cz: (box[2] + box[5]) / 2,
      kg: Math.max(4, weightOf(kind).kg * share),
    })));
  }
  const home = (p, y, piece) => {
    const c = Math.cos(p.yaw), n = Math.sin(p.yaw);
    return { x: p.x + piece.cx * c + piece.cz * n, y: y + piece.box[1], z: p.z - piece.cx * n + piece.cz * c, yaw: p.yaw };
  };
  knocks?.add({
    near(point, reach) {
      const out = [];
      for (const p of plan) {
        const y = placed.get(p.key);
        if (y === undefined || y === false || Math.abs(p.x - point.x) > reach + 3.5 || Math.abs(p.z - point.z) > reach + 3.5) continue;
        const parts = pieces.get(p.kind);
        if (!parts) out.push({ key: p.key, kind: p.kind, x: p.x, z: p.z, y, yaw: p.yaw });
        else parts.forEach((piece, i) => out.push({ key: p.key + '#' + i, kind: p.kind, ...home(p, y, piece), size: piece.size, kg: piece.kg }));
      }
      return out;
    },
  });
  /** A group one of whose pieces is loose is drawn piece by piece from then on. */
  function takeApart(p, y) {
    const parts = pieces.get(p.kind);
    if (!parts || broken.has(p.key) || !parts.some((_, i) => knocks.knocked(p.key + '#' + i))) return;
    broken.add(p.key);
    parts.forEach((piece, i) => {
      const meshes = models.get(p.kind).near.flatMap((mesh, m) => {
        if (!piece.triangles[m].length) return [];
        const one = pieceMesh(mesh.geometry, mesh.material, piece.triangles[m], piece.box);
        one.castShadow = mesh.castShadow; one.receiveShadow = true;
        return [one];
      });
      loosened.add(p.key + '#' + i, meshes, home(p, y, piece));
    });
  }
  const knockPose = new T.Matrix4();
  function write(position) {
    const lists = new Map();
    for (const p of plan) {
      const d2 = (p.x - position.x) ** 2 + (p.z - position.z) ** 2;
      if (d2 > PATIO_HIDE_M ** 2) continue;
      if (!placed.has(p.key) || placed.get(p.key) === false) {
        let y = level(p);
        if (y === false && p.or && inWall(p)) { placed.delete(p.key); Object.assign(p, p.or, { or: null }); y = level(p); }
        placed.set(p.key, y);
      }
      const y = placed.get(p.key);
      if (y === false) continue;
      if (!models.has(p.kind)) load(p.kind);
      takeApart(p, y);
      if (broken.has(p.key)) continue;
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
          const knocked = knocks?.pose(item.key);
          rotation.setFromAxisAngle(up, item.yaw);
          target.setMatrixAt(n, knocked ? knockedMatrix(knocked, knockPose) : matrix.compose(at.set(item.x, item.y, item.z), rotation, one));
        });
        target.count = list.length;
        target.instanceMatrix.needsUpdate = true;
        target.computeBoundingSphere();
      });
    }
    if (broken.size) loosened.update(knocks);
    last.copy(position);
    dirty = false;
  }

  return {
    group,
    update(position) {
      if (disposed || !plan.length) return;
      townTables();
      if (knocks && seen !== knocks.changes()) {
        seen = knocks.changes(); dirty = true;
        // (all put back: the groups are drawn whole again)
        if (broken.size && ![...broken].some((key) => pieces.get(plan.find((p) => p.key === key).kind).some((_, i) => knocks.knocked(key + '#' + i)))) { loosened.clear(); broken.clear(); }
      }
      // Failed probes are checked again on each write: curb chunks stream in as the camera moves.
      if (frame++ % 60 === 0) dirty = true;
      if (dirty || knocks?.moving() || (position.x - last.x) ** 2 + (position.z - last.z) ** 2 > 16) write(position);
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
      return { planned: plan.length, onSidewalk: shown, checked: placed.size, walled, drawn, lampOn, probes };
    },
    items: () => plan,
    /** Circles ({x, z, reach}) over every patio that is shown or not checked yet, for the furniture plan. */
    footprints() {
      const out = [];
      for (const p of plan) {
        if (placed.get(p.key) === false) continue;
        const tx = Math.cos(-p.yaw), tz = Math.sin(-p.yaw), n = Math.max(1, Math.ceil(p.width / 1.2));
        for (let i = 0; i <= n; i++) {
          const a = -p.width / 2 + (p.width * i) / n;
          out.push({ x: p.x + tx * a, z: p.z + tz * a, reach: Math.max(0.6, p.depth / 2) + 0.2, kind: 'patio' });
        }
      }
      return out;
    },
    dispose() {
      disposed = true;
      for (const model of models.values()) if (typeof model !== 'string') for (const mesh of [...model.near, ...model.far]) mesh.dispose();
      scene.remove(group);
    },
  };
}
