// The Chestnut Street stairway (Culebra Terrace up to the dead-end stub west of Larkin Street) and the steps at the end
// of Culebra Terrace up to Lombard Street: concrete treads on the survey's slope, handrails, the guard rail across the
// stub's end, and the planted beds of the stairway garden. The plan is site.mjs; the pines are the city's own trees.
// One call from main.js, built late when the player comes near (air-perf/start-queue.js):
//   chestnutStepsSteps(scene, world, { quality, ground })
// It draws with the Lombard block's materials (lombard/materials.js), so it adds no shader program, and it moves no
// ground, road or collider: it is drawn on what is there.
import * as T from 'three';
import { Mesher, rgb, tone, hash } from '../lombard/mesher.js';
import { createMaterials, PAT } from '../lombard/materials.js';
import { buildHouse, buildHouseFar } from '../lombard/houses.js';
import { buildingRecordMap } from '../city/building-records.mjs';
import { COTTAGE_IDS, cottageSpec } from './cottages.mjs';
import { runSteps } from '../air-perf/steps.mjs';
import { CHESTNUT, CULEBRA, CULEBRA_STEPS, FLIGHTS, RAILS, GUARD, BEDS, treads, treadHeightAt, LENGTH } from './site.mjs';

/** Beyond this many metres from the middle of the stairway nothing is drawn (a few pixels from there). */
export const FAR_M = 480;
const COL = Object.freeze({
  tread: rgb('#bdb8ad'), riser: rgb('#a39e93'), skirt: rgb('#9a958b'), rail: rgb('#1c2023'), mulch: [0.13, 0.22, 0.08], // (Lombard's beds: the mulch pattern under low leaves)
  leaves: [rgb('#4d6b37'), rgb('#5c7a3c'), rgb('#3f5a30'), rgb('#6b8445')],
  flowers: [rgb('#7f6fc2'), rgb('#e6e0d2'), rgb('#d77a8f'), rgb('#e9c04f')], // agapanthus, white roses, pink roses, poppies
});

/** The treads of every flight, by name: the Chestnut flights, and Culebra Terrace's. */
export function stairPlan(ground) {
  const out = {};
  for (const f of FLIGHTS) out[f.name] = { frame: CHESTNUT, flight: f, treads: treads(ground, CHESTNUT, f) };
  out.culebra = { frame: CULEBRA, flight: CULEBRA.flight, treads: treads(ground, CULEBRA, CULEBRA.flight, CULEBRA_STEPS.tread) };
  return out;
}

const P = (frame, u, v, y) => { const [x, z] = frame.at(u, v); return [x, y, z]; };

/** One flight: tread tops, risers, and the skirts down its two sides into the slope. */
function flight(m, ground, { frame, treads: list }) {
  const up = [frame.along[0], 0, frame.along[1]], left = [frame.left[0], 0, frame.left[1]];
  list.forEach((t, i) => {
    const below = i ? list[i - 1].y : Math.min(ground(...frame.at(t.u0, t.v0)), ground(...frame.at(t.u0, t.v1))) - 0.05;
    const a = P(frame, t.u0, t.v0, t.y), b = P(frame, t.u1, t.v0, t.y), c = P(frame, t.u1, t.v1, t.y), d = P(frame, t.u0, t.v1, t.y);
    m.stone.quadFacing(a, b, c, d, i % 2 ? COL.tread : tone(COL.tread, 0.97), [0, 1, 0], PAT.concrete);
    // the riser: from the tread below up to this one, facing down the steps
    m.stone.quadFacing(P(frame, t.u0, t.v0, below), a, d, P(frame, t.u0, t.v1, below), COL.riser, [-up[0], 0, -up[2]], PAT.concrete);
    // the skirts: 40 cm of concrete below the tread's edge, into the ground
    for (const [v, dir] of [[t.v0, -1], [t.v1, 1]]) {
      const lo = Math.min(ground(...frame.at(t.u0, v)), ground(...frame.at(t.u1, v))) - 0.12;
      m.stone.quadFacing(P(frame, t.u0, v, lo), P(frame, t.u1, v, lo), P(frame, t.u1, v, t.y), P(frame, t.u0, v, t.y), COL.skirt, [left[0] * dir, 0, left[2] * dir], PAT.concrete);
    }
  });
}

/** A handrail along stairway line v from u0 to u1, over the treads of `list`: posts every 1.6 m, a top rail and a mid rail. */
function handrail(m, frame, list, v, u0, u1) {
  const n = Math.max(1, Math.round((u1 - u0) / 1.6)), posts = [];
  for (let i = 0; i <= n; i++) { const u = u0 + (u1 - u0) * i / n; posts.push(P(frame, u, v, treadHeightAt(list, u))); }
  for (const p of posts) m.metal.tube([p[0], p[1] - 0.05, p[2]], [p[0], p[1] + 0.95, p[2]], 0.022, COL.rail, 5);
  for (let i = 1; i < posts.length; i++) {
    const p = posts[i - 1], q = posts[i];
    m.metal.tube([p[0], p[1] + 0.95, p[2]], [q[0], q[1] + 0.95, q[2]], 0.026, COL.rail, 6);
    m.metal.tube([p[0], p[1] + 0.48, p[2]], [q[0], q[1] + 0.48, q[2]], 0.016, COL.rail, 4);
  }
  return posts.length;
}

/** The planted beds: dark mulch on the slope, and round shrubs, some in flower. */
function beds(m, ground) {
  for (const [u0, u1, v0, v1] of BEDS) {
    const nu = Math.max(1, Math.ceil((u1 - u0) / 1.5)), nv = Math.max(1, Math.ceil((v1 - v0) / 1.5));
    const at = (i, j) => { const u = u0 + (u1 - u0) * i / nu, v = v0 + (v1 - v0) * j / nv, [x, z] = CHESTNUT.at(u, v); return [x, ground(x, z) + 0.05, z]; };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) m.planting.quadFacing(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), COL.mulch, [0, 1, 0], PAT.mulch);
    const pitch = 0.95;
    for (let u = u0 + 0.5, row = 0; u < u1 - 0.3; u += pitch * 0.87, row++) {
      for (let v = v0 + 0.45 + (row % 2) * pitch / 2; v < v1 - 0.35; v += pitch) {
        const ju = u + (hash(u, v, 1) - 0.5) * 0.4, jv = v + (hash(u, v, 2) - 0.5) * 0.4, [x, z] = CHESTNUT.at(ju, jv);
        const r = 0.26 + 0.2 * hash(u, v, 3), bloom = hash(u, v, 4);
        const leaf = COL.leaves[Math.floor(hash(u, v, 5) * COL.leaves.length)];
        const colour = bloom < 0.3 ? tone(leaf, 1, COL.flowers[Math.floor(hash(u, v, 6) * COL.flowers.length)], 0.6) : leaf;
        m.blobs.push({ p: [x, ground(x, z) + r * 0.35, z], s: [r * 1.15, r * (0.6 + 0.2 * hash(u, v, 7)), r * 1.15], c: colour });
      }
    }
  }
}

export function* chestnutStepsSteps(scene, world, { quality = 'high', ground } = {}) {
  const shadows = quality !== 'low';
  const materials = createMaterials();
  const m = { stone: new Mesher(), planting: new Mesher(), metal: new Mesher(), wall: new Mesher(), roof: new Mesher(), glass: new Mesher(), blobs: [] };
  const far = new Mesher();
  // Culebra Terrace's houses as cottages, on the city's footprints (cottages.mjs)
  const records = buildingRecordMap(world.tiles, COTTAGE_IDS);
  const built = [];
  COTTAGE_IDS.forEach((id, i) => {
    const rec = records.get(id);
    if (!rec) return;
    const spec = { ...cottageSpec(id, rec.footprint, i) };
    spec.pat = PAT[spec.pat];
    buildHouse(m, spec, rec, ground, [...records.values()].filter((o) => o !== rec));
    buildHouseFar(far, spec, rec, ground);
    built.push(id);
  });
  yield;
  const plan = stairPlan(ground);
  for (const name of Object.keys(plan)) { flight(m, ground, plan[name]); yield; }
  // the rails: the wide flight's on its two edges and down the middle, the side flights' on both edges
  let posts = 0;
  for (const [v, u0, u1] of RAILS) {
    const f = u1 <= FLIGHTS[0].u[1] + 0.01 ? plan.wide : v > 0 ? plan.north : plan.south;
    posts += handrail(m, CHESTNUT, f.treads, v, u0, u1);
  }
  posts += handrail(m, CULEBRA, plan.culebra.treads, CULEBRA.flight.v[1] - 0.08, 0.2, CULEBRA.len - 0.2);
  // the guard rail across the stub's dead end: on the ground at its edge, over the pines below
  {
    const g = (v) => ground(...CHESTNUT.at(GUARD.u, v));
    const n = Math.round((GUARD.v[1] - GUARD.v[0]) / 1.5), pts = [];
    for (let i = 0; i <= n; i++) { const v = GUARD.v[0] + (GUARD.v[1] - GUARD.v[0]) * i / n; pts.push(P(CHESTNUT, GUARD.u, v, g(v))); }
    for (const p of pts) m.metal.tube([p[0], p[1] - 0.05, p[2]], [p[0], p[1] + 1.05, p[2]], 0.03, COL.rail, 5);
    for (let i = 1; i < pts.length; i++) for (const h of [1.05, 0.55, 0.12]) m.metal.tube([pts[i - 1][0], pts[i - 1][1] + h, pts[i - 1][2]], [pts[i][0], pts[i][1] + h, pts[i][2]], h > 1 ? 0.03 : 0.018, COL.rail, 5);
    posts += pts.length;
  }
  yield;
  beds(m, ground);
  yield;

  const near = new T.Group(); near.name = 'chestnut-steps:near';
  const count = {};
  for (const key of ['stone', 'planting', 'metal', 'wall', 'roof', 'glass']) {
    if (!m[key].triangles) continue;
    const mesh = new T.Mesh(m[key].geometry(), materials[key]);
    mesh.name = 'chestnut-steps:' + key;
    mesh.castShadow = shadows && key !== 'planting' && key !== 'glass';
    mesh.receiveShadow = true;
    count[key] = m[key].triangles;
    near.add(mesh);
  }
  if (m.blobs.length) {
    const ball = new T.SphereGeometry(1, 7, 5); // 56 triangles
    const blobs = new T.InstancedMesh(ball, materials.blossom, m.blobs.length);
    const M = new T.Matrix4(), Q = new T.Quaternion(), colour = new T.Color();
    m.blobs.forEach((b, i) => {
      Q.setFromEuler(new T.Euler(i * 0.7, i * 1.9, i * 0.3));
      blobs.setMatrixAt(i, M.compose(new T.Vector3(...b.p), Q, new T.Vector3(...b.s)));
      blobs.setColorAt(i, colour.setRGB(...b.c));
    });
    blobs.name = 'chestnut-steps:shrubs'; blobs.castShadow = shadows; blobs.receiveShadow = true;
    blobs.computeBoundingSphere();
    count.shrubs = m.blobs.length * 56;
    near.add(blobs);
  }
  yield;
  const [cx, cz] = CHESTNUT.at(LENGTH / 2, 0), cy = ground(cx, cz);
  const lod = new T.LOD();
  lod.name = 'chestnut-steps';
  lod.position.set(cx, cy, cz);
  near.position.set(-cx, -cy, -cz);
  lod.addLevel(near, 0);
  // beyond FAR_M the cottages' plain far shapes (the city's blocks are hidden near and far)
  const farMaterial = new T.MeshStandardMaterial({ name: 'chestnut-steps:far', vertexColors: true, roughness: 0.9, metalness: 0 });
  const farMesh = new T.Mesh(far.geometry(), farMaterial);
  farMesh.name = 'chestnut-steps:far';
  farMesh.position.set(-cx, -cy, -cz);
  lod.addLevel(farMesh, FAR_M);
  scene.add(lod);
  const triangles = Object.values(count).reduce((a, b) => a + b, 0);
  const info = () => ({ treads: Object.fromEntries(Object.entries(plan).map(([k, f]) => [k, f.treads.length])), posts, shrubs: m.blobs.length, cottages: built.length, count, triangles, farTriangles: far.triangles });
  if (typeof window !== 'undefined') window.__chestnutSteps = { info };
  return {
    object: lod, info, replacedIds: built,
    dispose() { lod.removeFromParent(); lod.traverse((o) => o.geometry?.dispose()); for (const mat of Object.values(materials)) mat.dispose?.(); farMaterial.dispose(); },
  };
}
/** All the steps at once. */
export function createChestnutSteps(...args) { return runSteps(chestnutStepsSteps(...args)); }
