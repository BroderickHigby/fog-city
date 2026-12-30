// Lombard Street, the crooked block between Hyde and Leavenworth: the eight brick bends, the hydrangea beds and
// box hedges, the stairways, the houses of both sides, the lamps, the visitors and the queue at Hyde.
// One call from main.js: createLombard(scene, world, { quality, ground }). It returns the city footprints the
// houses replace (main.js hides them near and far with the other replaced buildings). The road graph and the
// kerb lines are set in world.mjs (site.mjs correctLombardRoads, addLombardWalls).
// Distance tiers use THREE.LOD and the night light reads the shared fcNight, so main.js needs no per-frame hook.
import * as T from 'three';
import { buildingRecordMap } from '../city/building-records.mjs';
import { Mesher } from './mesher.js';
import { createMaterials } from './materials.js';
import { streetSteps, buildStreetFar } from './street.js';
import { hydrangeaSteps } from './gardens.js';
import { HOUSES, buildHouse, buildHouseFar } from './houses.js';
import { propsSteps } from './props.js';
import { fromUV, toUV, LENGTH } from './site.mjs';
import { runSteps } from '../air-perf/steps.mjs';

// The queue of cars at Hyde (main.js adds them to parked.cars before the parked view is built).
export { lombardQueueCars } from './queue.mjs';

/** Beyond this distance from the middle of the block the far tier is drawn. */
export const FAR_M = 520;

export function* lombardSteps(scene, world, { quality = 'high', ground } = {}) {
  const root = new T.Group();
  root.name = 'Lombard Street';
  const shadows = quality !== 'low';
  const started = typeof performance !== 'undefined' ? performance.now() : 0;
  const materials = createMaterials();
  const m = { paving: new Mesher(), stone: new Mesher(), planting: new Mesher(), wall: new Mesher(), roof: new Mesher(), metal: new Mesher(), glass: new Mesher(), blobs: [] };
  // the houses, on the city's own footprints
  const records = buildingRecordMap(world.tiles, HOUSES.map(h => h.id));
  // where the house fronts stand at a station: the gardens between them and the stairs follow it
  const rings = HOUSES.flatMap((h) => (records.has(h.id) ? [{ side: h.side, ring: records.get(h.id).footprint.map(([x, z]) => toUV(x, z)) }] : []));
  const frontLine = (side, u) => {
    let best = null;
    for (const r of rings) {
      if (r.side !== side) continue;
      for (let i = 0; i < r.ring.length; i++) {
        const a = r.ring[i], b = r.ring[(i + 1) % r.ring.length];
        if ((a[0] - u) * (b[0] - u) > 0 || a[0] === b[0]) continue;
        const v = a[1] + (b[1] - a[1]) * (u - a[0]) / (b[0] - a[0]);
        if (best === null || (side > 0 ? v < best : v > best)) best = v;
      }
    }
    return best;
  };
  yield* streetSteps(m, ground, { frontLine });
  const f = { far: new Mesher() };
  const built = [];
  for (const spec of HOUSES) {
    const rec = records.get(spec.id);
    if (!rec) continue;
    yield;
    buildHouse(m, spec, rec, ground, [...records.values()].filter((o) => o !== rec));
    buildHouseFar(f.far, spec, rec, ground);
    built.push(spec.id);
  }
  const near = new T.Group(); near.name = 'lombard:near';
  const count = {};
  for (const [key, mesher] of Object.entries(m)) {
    if (!(mesher instanceof Mesher) || !mesher.triangles) continue;
    const mesh = new T.Mesh(mesher.geometry(), materials[key]);
    mesh.name = 'lombard:' + key;
    mesh.castShadow = shadows && /planting|wall|roof/.test(key);
    mesh.receiveShadow = true;
    count[key] = mesher.triangles;
    near.add(mesh);
    yield;
  }
  const hydrangeas = yield* hydrangeaSteps(materials, ground, { shadows, leaves: quality !== 'low' });
  near.add(hydrangeas.group);
  // round masses of blossom and leaf: the bougainvillea on 1040, the shrubs of the gardens
  yield;
  const blobList = m.blobs ?? [];
  if (blobList.length) {
    const ball = new T.SphereGeometry(1, 7, 5);   // 56 triangles, normals along the radius
    const blobs = new T.InstancedMesh(ball, materials.blossom, blobList.length);
    const M = new T.Matrix4(), Q = new T.Quaternion(), colour = new T.Color();
    blobList.forEach((b, i) => {
      Q.setFromEuler(new T.Euler(i * 0.7, i * 1.9, i * 0.3));
      blobs.setMatrixAt(i, M.compose(new T.Vector3(...b.p), Q, new T.Vector3(...b.s)));
      blobs.setColorAt(i, colour.set(b.c).multiplyScalar(b.k ?? 1));
    });
    blobs.name = 'lombard:blossom'; blobs.castShadow = shadows; blobs.receiveShadow = true;
    blobs.computeBoundingSphere();
    count.blossom = blobList.length * 56;
    near.add(blobs);
  }

  yield;
  const props = yield* propsSteps(near, ground, { shadows, trigger: near.children.find((o) => o.name === 'lombard:paving') });

  yield;
  // far tier
  buildStreetFar(f, ground);
  yield;
  const farMaterial = new T.MeshStandardMaterial({ name: 'lombard:far', vertexColors: true, roughness: 0.9, metalness: 0 });
  const far = new T.Mesh(f.far.geometry(), farMaterial);
  far.name = 'lombard:far';

  const [cx, cz] = fromUV(LENGTH / 2, 2.3), cy = ground(cx, cz);
  const lod = new T.LOD();
  lod.name = 'lombard:tiers';
  lod.position.set(cx, cy, cz);
  for (const o of [near, far]) o.position.set(-cx, -cy, -cz);
  lod.addLevel(near, 0);
  lod.addLevel(far, FAR_M);
  root.add(lod);
  scene.add(root);

  const buildMs = typeof performance !== 'undefined' ? performance.now() - started : 0;
  const nearTriangles = Object.values(count).reduce((a, b) => a + b, 0) + hydrangeas.triangles;
  const info = () => ({ near: count, nearTriangles, shrubs: hydrangeas.shrubs, heads: hydrangeas.heads, headTriangles: hydrangeas.headTriangles, houses: built.length, props: props.info(), farTriangles: f.far.triangles, buildMs: Math.round(buildMs) });
  if (typeof window !== 'undefined') window.__lombard = { info };
  return {
    replacedIds: built,
    object: root,
    info,
    dispose() { root.removeFromParent(); root.traverse((o) => o.geometry?.dispose()); for (const mat of Object.values(materials)) mat.dispose(); },
  };
}
/** createLombard, all its steps at once. */
export function createLombard(...args) { return runSteps(lombardSteps(...args)); }
