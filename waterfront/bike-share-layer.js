// Bike-share stations ("flye", models/bike-share/) on the streamed sidewalks near the camera.
//
// Placement is bike-share-placements.mjs, run on the same strip records the furniture layer
// reads: the live side-street chunks (createNeighborhoodCurbs stream) plus the route curbs near
// the camera. Stations come from models/bike-share/stations.json (real station positions, game
// metres); only stations within PLAN_M of the camera are planned, so a station far from any
// known kerb is simply skipped. One clone per placed station (clones share geometry and
// materials): bike-station-NN.glb within LOD1_M, bike-station-NN_lod1.glb out to DRAW_M, nothing
// beyond. light_dock and light_kiosk glow brighter at night (setWeather).
//
// main.js: const bikeShare = createBikeShareLayer(scene, {routeSegments, stream, assetRoot});
//          bikeShare.update(camera.position) once a frame; bikeShare.setWeather(weather).
//          ?bikeshare=0 turns it off.
import * as T from 'three';
import { createGltfLoader } from '../src/render/gltf-loader.ts';
import { createStandIns } from './air-perf/hand-over.js';
import { knockedMatrix } from './knockables/pose.js';
import { usedAt } from './load-time/used-at.mjs';
import { planBikeStations, planReach, stationSize, STATION_FILES, STATION_LENGTH_M } from './bike-share-placements.mjs';

export const BIKE_SHARE_LOD1_M = 45;
export const BIKE_SHARE_DRAW_M = 180;
const PLAN_M = 260;
const LAMPS = { light_dock: [1.2, 4], light_kiosk: [0.35, 1.1] };   // [day, night] emissive intensity

export function createBikeShareLayer(scene, { routeSegments = [], stream, assetRoot = '', shadows = true, knocks = null } = {}) {
  const group = new T.Group();
  group.name = 'bike-share';
  scene.add(group);
  const base = new URL(assetRoot + 'models/bike-share/', location.href);
  const templates = new Map();   // file name -> Promise<Object3D | null>
  const lamps = new Set();
  let night = false, stations = [], lengths = STATION_LENGTH_M, planKey = '', laying = 0, frame = 0, disposed = false, skipped = {};
  const placed = new Map();      // station id -> {plan, laying, root, lod0, lod1} (laying: which laying of the sidewalks it was last planned on)
  const last = new T.Vector3(Infinity, 0, Infinity);
  // (the far model stays beside the near one until that is drawn whole)
  const standsIn = createStandIns(() => last.set(Infinity, 0, Infinity));

  fetch(new URL('stations.json', base)).then((r) => (r.ok ? r.json() : { stations: [] })).catch(() => ({ stations: [] }))
    .then((doc) => {
      stations = doc.stations ?? []; planKey = '';
      if (!stations.length) return;
      // (each file with the places it stands in, so that those in the start's street come first: load-time/used-at.mjs)
      for (const [size, file] of Object.entries(STATION_FILES)) {
        const at = stations.filter((st) => stationSize(st.capacity ?? st.size ?? 12) === Number(size)).map((st) => [st.x, st.z]);
        usedAt([`models/bike-share/${file}_lod1.glb`], at, { reach: BIKE_SHARE_DRAW_M });
        usedAt([`models/bike-share/${file}.glb`], at, { reach: BIKE_SHARE_LOD1_M, light: true });
      }
      for (const file of Object.values(STATION_FILES)) template(file + '_lod1.glb');
    });
  fetch(new URL('bike-share.json', base)).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((doc) => {
    const m = doc?.stations;
    if (m) lengths = { 8: m['bike-station-08']?.lengthM ?? 7.52, 12: m['bike-station-12']?.lengthM ?? 10.72, 19: m['bike-station-19']?.lengthM ?? 16.32 };
  });

  function applyLamp(material) {
    const pair = LAMPS[material.name];
    if (pair) material.emissiveIntensity = pair[night ? 1 : 0];
  }
  function template(file) {
    if (!templates.has(file)) templates.set(file, createGltfLoader().loadAsync(new URL(file, base).href).then((gltf) => {
      gltf.scene.traverse((node) => {
        if (!node.isMesh) return;
        node.receiveShadow = true;
        node.castShadow = shadows && !file.includes('_lod1');
        for (const m of [].concat(node.material)) if (LAMPS[m.name]) { lamps.add(m); applyLamp(m); }
      });
      return gltf.scene;
    }).catch((error) => { console.warn('bike share: ' + file + ' did not load (' + error.message + ')'); return null; }));
    return templates.get(file);
  }
  function ensure(entry, lod) {
    const key = lod ? 'lod1' : 'lod0';
    if (entry[key] !== undefined) return;
    entry[key] = null;
    template(entry.plan.file + (lod ? '_lod1.glb' : '.glb')).then((src) => {
      if (!src || disposed || !entry.root.parent) return;
      entry[key] = src.clone();
      entry[key].visible = false;
      if (!lod) entry.bikes = entry[key].children.flatMap(function find(o) { return /^bike_\d+$/.test(o.name) ? [o] : o.children.flatMap(find); });
      entry.root.add(entry[key]);
      last.set(Infinity, 0, Infinity);
    });
  }

  function replan(position) {
    if (!stations.length) return;
    const chunks = stream?.liveChunks?.() ?? [];
    const key = chunks.map((c) => c.key).sort().join(';') + '|' + Math.round(position.x / 64) + ',' + Math.round(position.z / 64);
    if (key === planKey) return;
    planKey = key;
    const segments = [];
    for (const chunk of chunks) segments.push(...chunk.segments);
    for (const seg of routeSegments) if ((seg.a.x - position.x) ** 2 + (seg.a.z - position.z) ** 2 < (PLAN_M + 40) ** 2) segments.push(seg);
    const near = (st) => (st.x - position.x) ** 2 + (st.z - position.z) ** 2 < PLAN_M * PLAN_M;
    const plan = planBikeStations(segments, stations, { near, lengths });
    skipped = plan.skipped;
    const keep = new Set();
    for (const st of plan.stations) {
      keep.add(st.id);
      const old = placed.get(st.id);
      if (old && old.plan.file === st.file && Math.hypot(old.plan.x - st.x, old.plan.z - st.z) < 0.05) { old.laying = laying; continue; }
      if (old) group.remove(old.root);
      const root = new T.Group();
      root.name = 'bike-share-' + st.id;
      root.position.set(st.x, st.y, st.z);
      root.rotation.order = 'YZX';
      root.rotation.set(0, st.yaw, st.tilt);
      group.add(root);
      placed.set(st.id, { plan: st, laying, root, lod0: undefined, lod1: undefined });
    }
    // A station whose curb left the live chunks keeps its spot while it is still near. One that the sidewalks laid again have no room for goes,
    // as soon as all the squares of street that its plan depends on are drawn: behind the cab that can be long after they were laid.
    const drawn = new Set(chunks.map((c) => c.key));
    const lost = ({ laying: then, plan: { station: { x, z }, len } }) => {
      if (then === laying) return false;
      const reach = planReach(len), square = (at) => Math.floor(at / 64);
      for (let cx = square(x - reach); cx <= square(x + reach); cx++) for (let cz = square(z - reach); cz <= square(z + reach); cz++) if (!drawn.has(cx + ',' + cz)) return false;
      return true;
    };
    for (const [id, entry] of placed) if (!keep.has(id) && (!near(entry.plan) || lost(entry))) { group.remove(entry.root); placed.delete(id); }
    last.set(Infinity, 0, Infinity);
  }

  // A car scatters the bikes and shoves the row of docks (knockables/knocks.mjs): each bike is its own object, and one still
  // in its dock when the row is struck comes off with it. They stand where the near model has them.
  const spot = new T.Vector3(), inverse = new T.Matrix4();
  function items(entry) {
    const { plan: st, root, bikes, lod0 } = entry;
    if (!bikes?.length || !lod0) return [];
    root.updateMatrixWorld();
    const out = entry.items ??= bikes.map((bike) => {
      bike.parent.localToWorld(spot.copy(bike.position));
      return { key: 'bike-share/' + st.id + '/' + bike.name, kind: 'share-bike', x: spot.x, y: spot.y, z: spot.z, yaw: st.yaw };
    });
    entry.row ??= { key: 'bike-share/' + st.id, kind: 'bike-dock-row', x: st.x, y: st.y, z: st.z, yaw: st.yaw, size: [st.len, 1.05, .5], parts: out };
    return [entry.row, ...out];
  }
  knocks?.add({
    near(point, reach) {
      const out = [];
      for (const entry of placed.values()) if (Math.abs(entry.plan.x - point.x) < reach + 9 && Math.abs(entry.plan.z - point.z) < reach + 9)
        for (const it of items(entry)) if (Math.hypot(it.x - point.x, it.z - point.z) < reach + (it.parts ? 9 : 1.2)) out.push(it);
      return out;
    },
  });
  /** The bikes and docks a car has struck, drawn where they fly and lie. */
  let changes = 0;
  function drawLoose() {
    if (!knocks || (knocks.changes() === changes && !knocks.moving())) return;
    changes = knocks.changes();
    for (const entry of placed.values()) if (entry.items) {
      inverse.copy(entry.lod0.matrixWorld).invert();
      let any = false;
      const show = (node, it) => {
        const pose = node && knocks.pose(it.key);
        if (pose) { any = true; node.matrixAutoUpdate = false; knockedMatrix(pose, node.matrix).premultiply(inverse); node.matrixWorldNeedsUpdate = true; }
        else if (node && !node.matrixAutoUpdate) { node.matrixAutoUpdate = true; node.matrixWorldNeedsUpdate = true; }
      };
      entry.bikes.forEach((bike, i) => show(bike, entry.items[i]));
      show(entry.lod0.getObjectByName(entry.plan.file + '_base'), entry.row);
      if (any !== Boolean(entry.loose)) { entry.loose = any; last.set(Infinity, 0, Infinity); }
    }
  }

  function write(position) {
    for (const entry of placed.values()) {
      const d2 = (entry.plan.x - position.x) ** 2 + (entry.plan.z - position.z) ** 2;
      const lod = d2 > BIKE_SHARE_DRAW_M ** 2 ? -1 : d2 > BIKE_SHARE_LOD1_M ** 2 && !entry.loose ? 1 : 0;
      if (lod >= 0) ensure(entry, lod);
      if (lod === 0 && !entry.lod0) ensure(entry, 1); // (one that is met at close range first, too)
      // Keep the far model up until the near one can be drawn, so a station never blinks out.
      const near0 = lod === 0 && entry.lod0;
      if (entry.lod0) entry.lod0.visible = lod === 0;
      if (entry.lod1) entry.lod1.visible = lod === 1 || (lod === 0 && (!near0 || standsIn(entry.lod0)));
      entry.root.visible = lod >= 0;
    }
    last.copy(position);
  }

  return {
    group,
    update(position) {
      if (disposed) return;
      if (frame++ % 15 === 0) replan(position);
      drawLoose();
      if ((position.x - last.x) ** 2 + (position.z - last.z) ** 2 > 4) write(position);
    },
    /** Looks now for sidewalks that came since the last turn (the loading photo asks before it goes: main.js). True: there is a new plan. */
    catchUp(position) { const was = planKey; if (!disposed) replan(position); return planKey !== was; },
    /** The sidewalks were laid again (main.js afterFullWorld): the rows are planned again at the next look. */
    refresh() { planKey = ''; laying++; },
    setWeather(weather) {
      night = weather === 'night';
      for (const m of lamps) applyLamp(m);
    },
    stats() {
      let lod0 = 0, lod1 = 0;
      for (const e of placed.values()) { if (e.lod0?.visible && e.root.visible) lod0++; if (e.lod1?.visible && e.root.visible) lod1++; }
      const at = [...placed.values()].map((e) => ({ id: e.plan.id, file: e.plan.file, x: Math.round(e.plan.x), z: Math.round(e.plan.z), d: Math.round(Math.hypot(e.plan.x - last.x, e.plan.z - last.z)), lod0: !!e.lod0, lod1: !!e.lod1 }));
      return { stations: stations.length, placed: placed.size, drawn: { lod0, lod1 }, skipped: { ...skipped }, at: at.slice(0, 8) };
    },
    placed: () => [...placed.values()].map((e) => e.plan),
    /** Circles ({x, z, reach}) along each placed station's dock row, for other layers to keep clear of. */
    footprints() {
      const out = [];
      for (const { plan: st } of placed.values()) {
        // Local +X (the dock row) in the world is (cos yaw, -sin yaw); see bike-share-placements.mjs.
        const ux = Math.cos(st.yaw), uz = -Math.sin(st.yaw), n = Math.max(2, Math.ceil(st.len / 1.4));
        for (let i = 0; i <= n; i++) {
          const a = -st.len / 2 + (st.len * i) / n;
          out.push({ x: st.x + ux * a, z: st.z + uz * a, reach: 1.1, kind: 'bike-share' });
        }
      }
      return out;
    },
    dispose() {
      disposed = true;
      scene.remove(group);
    },
  };
}
