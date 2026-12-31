// The bike-share stations a car scatters (waterfront/bike-share-layer.js, since Dec 24): each bike is a thing of the
// knocks of its own, and the row of docks is one too, which takes the bikes still in their docks with it. The
// stations stand where the game's own placing puts them (core/walkers.mjs createBikeDocks: bike-share-placements.mjs
// over the drive's kerbs, as the layer's replan does); the bikes stand where the station's close-up model has them,
// found in it as the layer's `find` finds them and placed by three as the layer's root places the model (`root`: the
// station's place, turned `YZX` by its yaw and the kerb's tilt). The models' nodes come from the people record
// (tools/game-walkers.mjs bikeStationModels: the GLB's own scene graph, as three's GLTFLoader makes it).
//
// The layer offers a station's things to the knocks once its close-up model has come (`items`: nothing before), which it
// asks for when the camera is within BIKE_SHARE_LOD1_M of it (`write`, `ensure(entry, 0)`) and keeps while the station
// stands. Here a station's things are offered from the first frame its place is that near the cab: the model's own
// download, a few frames in the page, is not waited for.
import * as T from 'three';

/** bike-share-layer.js BIKE_SHARE_LOD1_M: the close-up model within this of the camera. */
export const BIKE_NEAR_M = 45;
/** How far a station's things stand from its place: the layer's near() offers a row within `reach + 9` (half the longest, 16.3 m, and a bike's reach). */
export const BIKE_ROW_M = 9;

/**
 * `docks`: core/walkers.mjs createBikeDocks (its `placed()` plans, in the layer's order), `models`: the people record's
 * `bike.models`. Returns { source (the knocks' source: bike-share-layer.js's `knocks?.add({ near })`), frame(position)
 * (main.js frame `bikeShare?.update(camera.position)`: the close-up models come), items() (every station's things
 * offered now, the row first), rest(key) (the turn of the thing's own model where it stood, [x, y, z, w]) }.
 */
export function createBikeShare(docks, models = {}) {
  const near = new WeakSet();          // the plans whose close-up model has come (the layer's entry.lod0)
  const made = new WeakMap();          // plan -> { row, bikes, rests } (the layer's entry.items and entry.row, made once)
  const rests = new Map();             // key -> [x, y, z, w]
  /** bike-share-layer.js items(entry): the row, then its bikes. */
  function itemsOf(st) {
    if (!near.has(st)) return [];
    let entry = made.get(st);
    if (!entry) {
      const nodes = models[st.file];
      if (!nodes?.length) return [];
      // (replan: `root.position.set(st.x, st.y, st.z); root.rotation.order = 'YZX'; root.rotation.set(0, st.yaw, st.tilt);`, the
      // model's clone added to it, as ensure does; the GLTFLoader's scene a group holding the model's top nodes)
      const root = new T.Group();
      root.position.set(st.x, st.y, st.z);
      root.rotation.order = 'YZX';
      root.rotation.set(0, st.yaw, st.tilt);
      const scene = new T.Group(), made3 = nodes.map((n) => {
        const o = new T.Object3D();
        o.name = n.name;
        o.position.fromArray(n.t); o.quaternion.fromArray(n.r); o.scale.fromArray(n.s);
        return o;
      });
      nodes.forEach((n, i) => (n.parent < 0 ? scene : made3[n.parent]).add(made3[i]));
      root.add(scene);
      // (items: `root.updateMatrixWorld();` then each bike `bike.parent.localToWorld(spot.copy(bike.position))`)
      root.updateMatrixWorld();
      const spot = new T.Vector3();
      const find = (o) => (/^bike_\d+$/.test(o.name) ? [o] : o.children.flatMap(find));
      // (a node's whole turn where it stands, its own and every one above it; made whole, as the files keep a node's rotation in
      // floats a hair off one, which three draws as it is)
      const turn = (o) => { const q = new T.Quaternion(); for (let p = o; p; p = p.parent) q.premultiply(p.quaternion); q.normalize(); return [q.x, q.y, q.z, q.w]; };
      const bikes = scene.children.flatMap(find).map((bike) => {
        bike.parent.localToWorld(spot.copy(bike.position));
        const it = { key: 'bike-share/' + st.id + '/' + bike.name, kind: 'share-bike', x: spot.x, y: spot.y, z: spot.z, yaw: st.yaw };
        rests.set(it.key, turn(bike));
        return it;
      });
      const row = { key: 'bike-share/' + st.id, kind: 'bike-dock-row', x: st.x, y: st.y, z: st.z, yaw: st.yaw, size: [st.len, 1.05, .5], parts: bikes };
      // (the row's drawing is the model's `<file>_base`, under the station's turn)
      const base = scene.getObjectByName(st.file + '_base');
      rests.set(row.key, base ? turn(base) : turn(root));
      entry = { row, bikes };
      made.set(st, entry);
    }
    return [entry.row, ...entry.bikes];
  }
  return {
    source: {
      // (bike-share-layer.js: `knocks?.add({ near(point, reach) { ... } })`)
      near(point, reach) {
        const out = [];
        for (const st of docks.placed()) if (Math.abs(st.x - point.x) < reach + 9 && Math.abs(st.z - point.z) < reach + 9)
          for (const it of itemsOf(st)) if (Math.hypot(it.x - point.x, it.z - point.z) < reach + (it.parts ? 9 : 1.2)) out.push(it);
        return out;
      },
    },
    /** write(): a station within BIKE_SHARE_LOD1_M of the camera has its close-up model asked for; here it has come. */
    frame(position) {
      for (const st of docks.placed()) if ((st.x - position.x) ** 2 + (st.z - position.z) ** 2 <= BIKE_NEAR_M ** 2) near.add(st);
    },
    items: () => docks.placed().flatMap(itemsOf),
    /** Every thing offered now of the stations whose place is within `m` of `point` (each axis), wherever along the station it stands. */
    near(point, m) {
      const out = [];
      for (const st of docks.placed()) if (Math.abs(st.x - point.x) < m && Math.abs(st.z - point.z) < m) out.push(...itemsOf(st));
      return out;
    },
    rest: (key) => rests.get(key) ?? null,
  };
}
