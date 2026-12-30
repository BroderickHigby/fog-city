// Instanced street furniture on the sidewalk strips near the camera: hydrants, litter bins,
// benches, news racks and bike racks off (and on) the guided route.
//
// Placement is street-furniture-plan.mjs, run on the same strip records the game draws and
// drives on: the route curbs (makeCurbs) and the streamed side-street chunks
// (createNeighborhoodCurbs). Route strips join the plan chunk by chunk, keyed like the
// stream (midpoint in a live 64 m chunk), so the furniture follows the curb streaming.
// Shop doors come from public/tiles/sf/storefronts.json (loaded once, after boot).
//
// Models: public/models/street/furniture.json maps a kind to a GLB beside it
// ({"models": {"bench": "bench.glb", "hydrant": "../hydrant.glb"}}). A kind with no entry,
// or a file that fails to load, draws a placeholder box with the right footprint. Only
// listed files are requested, so a missing model never causes a 404.
// The manifest may also give "lod1" ({kind: file}) and "lodM": items farther than lodM metres draw
// the lod1 file. Litter bin, bench, news rack and bike rack are the street furniture kit's GLBs
// (street-furniture-kit/): their ground-contact card is left out here and a *_paint material takes
// one of six body colours per item. `obstacles` (a list or a function) gives circles {x, z, reach}
// the plan keeps clear of: the kit's own hand-placed and kit-only props.
// GLB contract: +Y up, front at -Z, base at y = 0, metres. Each mesh of a GLB becomes one
// InstancedMesh (its node transform baked in), so a kind costs one draw per part.
//
// Culling: per kind, only items within FURNITURE_KINDS[kind].drawM of the camera are
// written to the instance buffers; the buffers are rewritten when the camera moves 6 m or
// the strips change.
//
// main.js: const furniture = createStreetFurnitureLayer(scene, {routeSegments, stream, roads, streetJson, assetRoot});
//          furniture.update(camera.position) once a frame. ?furniture=0 turns it off.
import * as T from 'three';
import { cullInstances, passCullFor } from '../src/render/pass-cull.ts';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { CHUNK_M } from './neighborhood-curbs.mjs';
import { FURNITURE_KINDS, planFurniture, hash01 } from './street-furniture-plan.mjs';
import { usedAt } from './load-time/used-at.mjs';
import { besideOld } from './air-perf/hand-over.js';
import { knockedMatrix } from './knockables/pose.js';
// The light kinds a car knocks over (knockables/knocks.mjs); before, the car drove through every item here.
const KNOCKED_HERE = new Set(['litter-bin', 'bench', 'news-rack', 'bike-rack', 'hydrant']);

const PAINT = ['#ffffff', '#3d6fbd', '#c2392f', '#e6b021', '#3f9658', '#30343a'].map((c) => new T.Color(c));
const chunkOf = (seg) => Math.floor((seg.a.x + seg.b.x) / 2 / CHUNK_M) + ',' + Math.floor((seg.a.z + seg.b.z) / 2 / CHUNK_M);

function placeholderParts(kind) {
  const [w, h, d] = FURNITURE_KINDS[kind].size;
  const geometry = new T.BoxGeometry(w, h, d);
  geometry.translate(0, h / 2, 0);
  const material = new T.MeshStandardMaterial({ name: 'furniture-placeholder-' + kind, color: FURNITURE_KINDS[kind].color, roughness: 0.75, metalness: 0 });
  return [{ geometry, material }];
}

async function modelParts(url) {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const parts = [];
  root.traverse((node) => {
    if (!node.isMesh || node.isSkinnedMesh) return;
    // The kit's contact card needs a fit to the paving under each instance; this layer has none.
    if (node.name === 'contact' || node.userData?.contactShadow) return;
    const all = [].concat(node.material);
    for (const m of all) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) if (m[k]) m[k].anisotropy = 8;
    // A multi-material mesh keeps its groups and its material array in one InstancedMesh.
    parts.push({ geometry: node.geometry.clone().applyMatrix4(node.matrixWorld), material: node.material, cast: !all.some((m) => m.transparent), paint: all.some((m) => /_paint$/.test(String(m.name))) });
  });
  if (!parts.length) throw Error('no meshes in ' + url);
  return parts;
}

export function createStreetFurnitureLayer(scene, { routeSegments = [], stream, roads, streetJson, assetRoot = '', shadows = true, obstacles = null, knocks = null } = {}) {
  const group = new T.Group();
  group.name = 'street-furniture';
  group.userData.keepOut = (zones) => layer.keepOut(zones);   // (for the trailer, which has the scene, not the layer)
  scene.add(group);
  // Every part is culled per instance and per pass at each screen render (src/render/pass-cull.ts).
  const passCull = scene?.isScene ? passCullFor(scene) : null;
  const cull = (mesh) => { if (passCull) cullInstances(mesh, passCull); return mesh; };
  const streets = new Map((roads?.edges ?? []).map((e) => [e.id, { name: e.name, kind: e.kind }]));
  const routeByChunk = new Map();
  for (const seg of routeSegments) {
    const key = chunkOf(seg), list = routeByChunk.get(key);
    if (list) list.push(seg); else routeByChunk.set(key, [seg]);
  }
  const kinds = Object.keys(FURNITURE_KINDS);
  const meshes = new Map(kinds.map((k) => [k, []]));
  const far = new Map(kinds.map((k) => [k, []]));   // lod1 parts, for kinds the manifest gives one
  // The parts that stood there before stay until those that take their place are drawn (air-perf/hand-over.js), else a bin is
  // gone for the moment in which the browser makes the new one's program. With each: did it stand far away too?
  const before = new Map(kinds.map((k) => [k, new Map()]));
  let lodM = 32;
  const matrix = new T.Matrix4(), rotation = new T.Quaternion(), up = new T.Vector3(0, 1, 0), one = new T.Vector3(1, 1, 1), at = new T.Vector3();
  let items = [], planKey = '', planMs = 0, frame = 0, dirty = true, doors = null, disposed = false;
  // (keepOut [{ x, z, r }]: no item drawn or met inside them; a trailer shot's drive line, waterfront/trailer; drift-takes-1)
  let keptOut = [];
  const kept = (item) => !keptOut.some((k) => (item.x - k.x) ** 2 + (item.z - k.z) ** 2 < k.r * k.r);
  const last = new T.Vector3(Infinity, 0, Infinity);
  const sources = Object.fromEntries(kinds.map((k) => [k, 'placeholder']));

  /** These parts are the kind from now on: close by, and with `distant` far away too. */
  function setParts(kind, parts, distant = null) {
    const old = meshes.get(kind), left = before.get(kind), alone = !far.get(kind).length;
    const room = Math.max(64, old[0]?.instanceMatrix.count ?? 0); // (not made anew while the old ones wait for them)
    const made = (list, store) => store.set(kind, list.map(({ geometry, material, cast = true, paint = false }, i) => {
      const mesh = new T.InstancedMesh(geometry, material, room);
      mesh.name = 'street-furniture-' + kind + (store === far ? '-lod1' : '') + (list.length > 1 ? '-' + i : '');
      mesh.count = 0;
      mesh.castShadow = shadows && cast && store !== far;
      mesh.receiveShadow = true;
      mesh.userData.paint = paint;
      group.add(mesh);
      return cull(mesh);
    }));
    made(parts, meshes);
    if (distant) made(distant, far);
    dirty = true;
    const leave = () => { left.delete(old); for (const mesh of old) { group.remove(mesh); mesh.dispose(); } };
    if (!old.some((mesh) => mesh.count > 0)) leave();
    else { left.set(old, alone); besideOld(distant ? [...meshes.get(kind), ...far.get(kind)] : meshes.get(kind), leave); }
  }
  for (const kind of kinds) setParts(kind, placeholderParts(kind));
  knocks?.add({
    near(point, reach) {
      const out = [];
      for (const item of items) {
        if (!KNOCKED_HERE.has(item.kind) || Math.abs(item.x - point.x) > reach + 1 || Math.abs(item.z - point.z) > reach + 1 || !kept(item)) continue;
        out.push({ key: 'layer:' + item.key, kind: item.kind, x: item.x, z: item.z, y: item.y, yaw: item.yaw });
      }
      return out;
    },
  });
  const knockPose = new T.Matrix4();

  // Models listed in the manifest replace the boxes as they arrive: all kinds at once, each one's light model first, which
  // stands close by too until the full one is in. (One file after the other, full models first, was the last thing that the
  // loading picture waited for: ten turns on a line that was full of the rest of the city by then.)
  async function show(kind, file, light) {
    const parts = (name) => modelParts(new URL(name, new URL(assetRoot + 'models/street/', location.href)).href);
    // (Round the camera, wherever it is: other parts tell far places for the same files. The hydrant's are told in roadside.js.)
    if (light) { usedAt(['models/street/' + light], 0); usedAt(['models/street/' + file], 0, { light: true }); }
    const full = parts(file);
    full.catch(() => {}); // (told below)
    try {
      const few = light ? await parts(light) : null;
      if (few && !disposed) { setParts(kind, few, few); sources[kind] = light; }
    } catch (error) { console.warn('street furniture: ' + kind + ' has no far model (' + error.message + ')'); }
    try {
      const all = await full;
      if (!disposed) { setParts(kind, all); sources[kind] = file; }
    } catch (error) { console.warn('street furniture: ' + kind + ' stays ' + sources[kind] + ' (' + error.message + ')'); }
  }
  fetch(assetRoot + 'models/street/furniture.json')
    .then((r) => (r.ok ? r.json() : { models: {} }))
    .catch(() => ({ models: {} }))
    .then(({ models = {}, lod1 = {}, lodM: switchM }) => {
      if (switchM > 0) lodM = switchM;
      for (const kind of kinds) if (models[kind] && !disposed) void show(kind, models[kind], lod1[kind]);
    });
  // (again when the shops of the whole city are in: load-time/start-area.mjs)
  const readDoors = () => streetJson?.('storefronts.json')
    .then((doc) => { doors = (doc?.storefronts ?? []).map((r) => ({ x: r.x, z: r.z })); planKey = ''; })
    .catch((error) => console.warn('street furniture: no storefronts (' + error.message + ')'));
  readDoors();

  function replan() {
    const chunks = stream?.liveChunks?.() ?? [];
    // Other layers' footprints (kit props, bike-share stations, patios) join the key: a station or
    // patio placed after the strips streamed in makes the plan step aside on the next pass.
    const held = (typeof obstacles === 'function' ? obstacles() : obstacles) ?? [];
    let heldSum = 0;
    for (const o of held) heldSum += o.x * 0.37 + o.z;
    const key = chunks.map((c) => c.key).sort().join(';') + (doors ? '|doors' : '') + '|' + held.length + ':' + Math.round(heldSum);
    if (key === planKey) return;
    planKey = key;
    const t0 = performance.now();
    const segments = [];
    for (const chunk of chunks) {
      segments.push(...chunk.segments);
      const route = routeByChunk.get(chunk.key);
      if (route) segments.push(...route);
    }
    if (!chunks.length) segments.push(...routeSegments);
    // Doors only matter near live strips.
    let near = null;
    if (doors && segments.length) {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const s of segments) { x0 = Math.min(x0, s.a.x); x1 = Math.max(x1, s.a.x); z0 = Math.min(z0, s.a.z); z1 = Math.max(z1, s.a.z); }
      near = doors.filter((d) => d.x > x0 - 12 && d.x < x1 + 12 && d.z > z0 - 12 && d.z < z1 + 12);
    }
    items = planFurniture(segments, { street: (id) => streets.get(id), doors: near, obstacles: held }).items;
    planMs = performance.now() - t0;
    dirty = true;
  }

  function write(position) {
    const visible = new Map(kinds.map((k) => [k, []]));
    for (const item of items) {
      const r = FURNITURE_KINDS[item.kind].drawM;
      if ((item.x - position.x) ** 2 + (item.z - position.z) ** 2 < r * r && kept(item)) visible.get(item.kind).push(item);
    }
    for (const kind of kinds) {
      const all = visible.get(kind), split = far.get(kind).length > 0;
      const isNear = (item) => (item.x - position.x) ** 2 + (item.z - position.z) ** 2 < lodM * lodM;
      const close = split ? all.filter(isNear) : all, old = [...before.get(kind)].map(([parts, alone]) => [parts, alone ? all : close]);
      for (const [parts, list] of [[meshes.get(kind), close], ...old, [far.get(kind), split ? all.filter((item) => !isNear(item)) : []]]) parts.forEach((mesh, i) => {
        let target = mesh;
        if (list.length > mesh.instanceMatrix.count) {
          target = new T.InstancedMesh(mesh.geometry, mesh.material, Math.ceil(list.length * 1.5));
          target.name = mesh.name; target.castShadow = mesh.castShadow; target.receiveShadow = true; target.userData.paint = mesh.userData.paint;
          group.remove(mesh); mesh.dispose(); group.add(target); cull(target); parts[i] = target;
        }
        list.forEach((item, n) => {
          const knocked = knocks?.pose('layer:' + item.key);
          rotation.setFromAxisAngle(up, item.yaw);
          if (knocked) knockedMatrix(knocked, matrix);
          else matrix.compose(at.set(item.x, item.y, item.z), rotation, one);
          target.setMatrixAt(n, matrix);
          if (target.userData.paint) target.setColorAt(n, PAINT[Math.floor(hash01(item.key) * PAINT.length)]);
        });
        target.count = list.length;
        target.instanceMatrix.needsUpdate = true;
        if (target.instanceColor) target.instanceColor.needsUpdate = true;
        target.computeBoundingSphere();
      });
    }
    last.copy(position);
    dirty = false;
  }

  const layer = {
    group,
    refresh: readDoors,
    /** Looks now for sidewalks that came since the last turn (the loading photo asks before it goes: main.js). True: there is a new plan. */
    catchUp() { const was = planKey; if (!disposed) replan(); return planKey !== was; },
    update(position) {
      if (disposed) return;
      if (frame++ % 15 === 0) replan();
      if (dirty || knocks?.moving() || (position.x - last.x) ** 2 + (position.z - last.z) ** 2 > 36) write(position);
    },
    /** The current plan (all items near live strips) and what is drawn. */
    stats() {
      const drawn = Object.fromEntries(kinds.map((k) => [k, meshes.get(k)[0]?.count ?? 0]));
      const planned = Object.fromEntries(kinds.map((k) => [k, items.filter((i) => i.kind === k).length]));
      return { planned, drawn, sources: { ...sources }, parts: Object.fromEntries(kinds.map((k) => [k, meshes.get(k).length])), planMs: Math.round(planMs * 10) / 10 };
    },
    items: () => items,
    keepOut(zones = []) { keptOut = zones.map(({ x, z, r }) => ({ x, z, r })); dirty = true; return keptOut.length; },
    dispose() {
      disposed = true;
      for (const lists of [meshes.values(), far.values(), ...[...before.values()].map((left) => left.keys())]) for (const list of lists) for (const mesh of list) mesh.dispose();
      scene.remove(group);
    },
  };
  return layer;
}
