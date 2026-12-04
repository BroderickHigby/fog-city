// The San Francisco Marina small craft harbors beside Marina Green (West Harbor and the East
// Harbor at Gashouse Cove): floating docks traced from a public-domain orthophoto, guide piles,
// gangways and the photographed moored boats, on Fog City's drawn bay water.
//
//   import {createHarbor} from './harbor/index.js';
//   const harbor=createHarbor(scene,{world,ground,roads});   // after loadWorld(); sync, no assets
//   each frame:  harbor.update(car,seconds);                 // car {x,z}; seconds: the drive's clock
//   optional:    harbor.setWeather('dusk'|'fog'|'clear');    // swell strength follows the weather
//   teardown:    harbor.dispose();
//
// Options: world (the sim world, for the drawn ground and its water mask), ground ((x,z) => drawn
// ground height; default meshGroundHeight(world,...)), roads (roads.json: keeps every hull and
// deck clear of streets), waterY (0), shadows (near boats cast shadows; default true),
// quality ('low' shortens the near radius and drops boat shadows).
//
// Budget: 7 draw calls at most (4 instanced boat meshes, 2 dock meshes, 1 instanced pile mesh) plus
// 2 shadow draws; no textures, no lights, no render targets, no per-boat CPU work per frame. Boats
// bob, roll, pitch and yaw in the vertex shader (motion.mjs); the CPU only re-sorts boats between
// the near and far meshes when the car has moved REBUCKET_M metres.
import * as T from 'three';
import { PHOTO } from './layout.mjs';
import { planHarborSteps, HULL_COLORS, CANVAS_COLORS } from './plan.mjs';
import { createBoatGeometries, createDockGeometry, createPileGeometry, REF, triangles } from './models.js';
import { MOTION_GLSL, PERIOD, sizeFactor, swellPhase, waveFactor } from './motion.mjs';
import { PRESETS } from '../art/presets.js';
import { deckAxis, deckUVs, useDeckMaps } from '../deck-surfaces/index.js';

export const BUDGET = Object.freeze({
  /** Boats closer than this use the detailed mesh (metres); they return to the far mesh past nearLeave. */
  nearRadius: 115, nearLeave: 130,
  /** At most this many detailed boats, nearest first. */
  nearMax: 110,
  /** Boats farther than this are not drawn (metres). */
  farCull: 3200,
  /** Re-sort boats after the car moves this far (metres). */
  rebucketM: 6,
  /** Draw calls: boats (near and far, sail and motor), docks per harbor, piles. */
  draws: 7,
  /** With detailed craft (craft.js): the nearest boats inside heroRadius use the GLB tier, at most heroMax. */
  heroRadius: 45, heroMax: 8,
});
const LOW = Object.freeze({ ...BUDGET, nearRadius: 80, nearLeave: 92, nearMax: 60 });
// Every surveyed boat and floating dock is inside this orthophoto. At the nominal cab
// cap of 54 m/s the extra 650 m allows 12 s of slices before even the nearest boat
// reaches its distant LOD, for an approach from outside. Spawning inside the range
// still uses the normal startup policy, so this is never a synchronous Wharf build.
export const HARBOR_PREFETCH = Object.freeze({ bounds: PHOTO.bounds, radius: BUDGET.farCull + 650 });


function linearColor(hex) { return new T.Color(hex); }

function boatMaterial(uniforms, depth, maps = null) {
  const textured = maps ? { map: maps.map, aoMap: maps.orm, roughnessMap: maps.orm, metalnessMap: maps.orm, roughness: 1, metalness: 1 } : {};
  const m = depth
    ? new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking })
    : new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0, envMapIntensity: 0.7, ...textured });
  m.name = depth ? 'harbor-boat-depth' : maps ? 'harbor-boat-craft' : 'harbor-boat';
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uHarborTime = uniforms.uHarborTime;
    shader.uniforms.uHarborWave = uniforms.uHarborWave;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aPart;
attribute vec3 aHull;
attribute vec3 aCanvas;
${MOTION_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
${depth ? 'harborSetup();' : ''}
transformed = harborMove(transformed);
// The optional flybridge drops under the water on boats without one.
if (aPart > 2.5 && aMotion.w < 0.5) transformed = vec3(0.0, -6.0, 0.0);`);
    if (!depth) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
harborSetup();
objectNormal = harborTurn(objectNormal);`)
        .replace('#include <color_vertex>', `#include <color_vertex>
if (aPart > 0.5 && aPart < 1.5) vColor.rgb *= aHull;
else if ((aPart > 1.5 && aPart < 2.5) || aPart > 3.5) vColor.rgb *= aCanvas;`);
    }
  };
  m.customProgramCacheKey = () => m.name;
  return m;
}

/** An instanced boat mesh with room for `capacity` boats. */
function boatMesh(geometry, capacity, material, depthMaterial, name) {
  const g = geometry.clone();
  g.setAttribute('aHull', new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3));
  g.setAttribute('aCanvas', new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3));
  g.setAttribute('aMotion', new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4));
  const mesh = new T.InstancedMesh(g, material, Math.max(1, capacity));
  mesh.name = name;
  mesh.count = 0;
  mesh.customDepthMaterial = depthMaterial;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  for (const k of ['aHull', 'aCanvas', 'aMotion']) g.attributes[k].setUsage(T.DynamicDrawUsage);
  return mesh;
}

/** Pedestals: one at the inner end of every second arm long enough to carry one. */
function pedestalsFor(decks) {
  const out = [];
  decks.forEach((d, i) => {
    if (d.kind !== 'finger' || d.length < 6 || i % 2) return;
    const fx = Math.sin(d.heading), fz = -Math.cos(d.heading);
    const r = -d.length / 2 + 0.9;
    out.push({ x: d.x + fx * r, z: d.z + fz * r, top: d.top, heading: d.heading });
  });
  return out;
}

/**
 * Build the harbors into `scene`. Returns { group, plan, update(car, seconds), setWeather(id),
 * info(), dispose() }.
 */
export function createHarbor(scene, options) {
  const steps = createHarborSteps(scene, options);
  let result;
  do { result = steps.next(); } while (!result.done);
  return result.value;
}

// The distant harbor can be assembled across frames. Keep the group off-scene until complete.
export function* createHarborSteps(scene, { world = null, ground = null, roads = null, waterY = 0, shadows = true, quality = 'high', surveyedFuelDock = false, craft = null } = {}) {
  if (!scene || typeof scene.add !== 'function') throw TypeError('createHarbor needs a scene');
  const steps = planHarborSteps({ world, ground, roads, waterY, surveyedFuelDock });
  let result, planMs = 0;
  do {
    const started = performance.now();
    result = steps.next();
    planMs += performance.now() - started;
    if (!result.done) yield;
  } while (!result.done);
  const plan = result.value;
  yield;
  const budget = quality === 'low' ? LOW : BUDGET;
  const castShadows = shadows && quality !== 'low';

  const group = new T.Group();
  group.name = 'waterfront-harbor';

  // Boats.
  const uniforms = { uHarborTime: { value: 0 }, uHarborWave: { value: waveFactor(PRESETS.dusk.water.waves) } };
  const material = boatMaterial(uniforms, false), depthMaterial = boatMaterial(uniforms, true);
  const geometries = createBoatGeometries();
  const boats = plan.boats;
  const byKind = { sail: boats.filter((b) => b.kind === 'sail'), motor: boats.filter((b) => b.kind === 'motor') };
  const meshes = {};
  for (const kind of ['sail', 'motor']) {
    yield;
    const n = byKind[kind].length;
    meshes[kind] = {
      near: boatMesh(geometries[kind].near, Math.min(n, budget.nearMax), material, depthMaterial, `harbor-${kind}-near`),
      far: boatMesh(geometries[kind].far, n, material, depthMaterial, `harbor-${kind}-far`),
    };
    meshes[kind].near.castShadow = castShadows;
    meshes[kind].near.receiveShadow = true;
    meshes[kind].far.receiveShadow = false;
    group.add(meshes[kind].near, meshes[kind].far);
    // Optional detailed tier from craft.js (LOD1 GLB), for the nearest few boats.
    if (craft?.[kind]?.lod1) {
      const c = craft[kind].lod1;
      meshes[kind].hero = boatMesh(c.geometry, Math.min(n, budget.heroMax), boatMaterial(uniforms, false, c.maps), depthMaterial, `harbor-${kind}-hero`);
      meshes[kind].hero.castShadow = castShadows;
      meshes[kind].hero.receiveShadow = true;
      group.add(meshes[kind].hero);
    }
  }
  // Fixed per-boat data: matrix, colours, motion inputs.
  const hullColors = HULL_COLORS.map(linearColor), canvasColors = CANVAS_COLORS.map(linearColor);
  const tmpM = new T.Matrix4(), tmpQ = new T.Quaternion(), tmpS = new T.Vector3(), tmpP = new T.Vector3(), up = new T.Vector3(0, 1, 0);
  const fixed = boats.map((b) => {
    const ref = REF[b.kind];
    const [lo, hi] = b.kind === 'sail' ? [0.27, 0.37] : [0.3, 0.4];
    const beam = Math.min(hi * b.length, Math.max(lo * b.length, b.beam));
    const sz = b.length / ref.length;
    tmpP.set(b.x, waterY, b.z);
    tmpQ.setFromAxisAngle(up, -b.heading);
    tmpS.set(beam / ref.beam, Math.pow(sz, 0.92), sz);
    const matrix = new T.Matrix4().compose(tmpP, tmpQ, tmpS);
    return {
      b, matrix, hull: hullColors[b.hull], canvas: canvasColors[b.canvas],
      motion: [b.phase, swellPhase(b.x, b.z), sizeFactor(b.length), b.flybridge ? 1 : 0],
    };
  });

  // Docks, per harbor, and piles.
  // The floats carry the marine concrete set as detail on their old colours; joints cross each walkway.
  const dockMaterial = useDeckMaps(new T.MeshStandardMaterial({ name: 'harbor-dock', vertexColors: true, roughness: 0.86, metalness: 0, side: T.DoubleSide }), 'concrete');
  const docks = [];
  for (const harbor of ['west', 'east']) {
    yield;
    const decks = plan.decks.filter((d) => d.harbor === harbor);
    if (!decks.length) continue;
    const geometry = createDockGeometry(decks, plan.gangways.filter((g) => g.harbor === harbor), pedestalsFor(decks), waterY);
    deckUVs(geometry, 'concrete', geometry.userData.deckTops.map(({ start, end, ring }) => ({ start, end, origin: ring[0], axis: deckAxis(ring) })));
    const mesh = new T.Mesh(geometry, dockMaterial);
    mesh.name = `harbor-docks-${harbor}`;
    mesh.receiveShadow = true;
    group.add(mesh);
    docks.push(mesh);
  }
  yield;
  const pileGeometry = createPileGeometry();
  const pileMaterial = new T.MeshStandardMaterial({ name: 'harbor-pile', vertexColors: true, roughness: 0.8, metalness: 0 });
  const piles = new T.InstancedMesh(pileGeometry, pileMaterial, Math.max(1, plan.piles.length));
  piles.name = 'harbor-piles';
  plan.piles.forEach((p, i) => {
    const base = waterY - 0.6;
    piles.setMatrixAt(i, tmpM.compose(tmpP.set(p.x, base, p.z), tmpQ.identity(), tmpS.set(1, p.top - base, 1)));
  });
  piles.count = plan.piles.length;
  piles.instanceMatrix.needsUpdate = true;
  piles.computeBoundingSphere();
  piles.receiveShadow = true;
  group.add(piles);

  // Near / far sorting.
  const near = new Uint8Array(boats.length);
  let lastX = NaN, lastZ = NaN, sorts = 0, sortMs = 0;
  const counts = { near: 0, far: 0, culled: 0, hero: 0 };
  function write(mesh, list) {
    const g = mesh.geometry, hull = g.attributes.aHull.array, canvas = g.attributes.aCanvas.array, motion = g.attributes.aMotion.array;
    list.forEach((f, i) => {
      mesh.setMatrixAt(i, f.matrix);
      hull[i * 3] = f.hull.r; hull[i * 3 + 1] = f.hull.g; hull[i * 3 + 2] = f.hull.b;
      canvas[i * 3] = f.canvas.r; canvas[i * 3 + 1] = f.canvas.g; canvas[i * 3 + 2] = f.canvas.b;
      motion.set(f.motion, i * 4);
    });
    mesh.count = list.length;
    mesh.instanceMatrix.needsUpdate = true;
    for (const k of ['aHull', 'aCanvas', 'aMotion']) g.attributes[k].needsUpdate = true;
    mesh.computeBoundingSphere();
  }
  function sort(x, z) {
    const t0 = performance.now();
    const lists = { sail: { near: [], far: [], hero: [] }, motor: { near: [], far: [], hero: [] } };
    const candidates = [];
    counts.culled = 0;
    fixed.forEach((f, i) => {
      const d = Math.hypot(f.b.x - x, f.b.z - z);
      if (d < (near[i] ? budget.nearLeave : budget.nearRadius)) candidates.push([d, i]);
      else if (d < budget.farCull) { near[i] = 0; lists[f.b.kind].far.push(f); }
      else { near[i] = 0; counts.culled++; }
    });
    candidates.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cap = { sail: meshes.sail.near.instanceMatrix.count, motor: meshes.motor.near.instanceMatrix.count };
    let nearCount = 0, heroCount = 0;
    for (const [d, i] of candidates) {
      const f = fixed[i], list = lists[f.b.kind], hero = meshes[f.b.kind].hero;
      if (hero && d < budget.heroRadius && heroCount < budget.heroMax && list.hero.length < hero.instanceMatrix.count) { near[i] = 1; list.hero.push(f); heroCount++; nearCount++; }
      else if (nearCount < budget.nearMax && list.near.length < cap[f.b.kind]) { near[i] = 1; list.near.push(f); nearCount++; }
      else { near[i] = 0; list.far.push(f); }
    }
    for (const kind of ['sail', 'motor']) {
      write(meshes[kind].near, lists[kind].near); write(meshes[kind].far, lists[kind].far);
      if (meshes[kind].hero) write(meshes[kind].hero, lists[kind].hero);
    }
    counts.near = nearCount; counts.hero = heroCount;
    counts.far = boats.length - nearCount - counts.culled;
    lastX = x; lastZ = z; sorts++;
    sortMs = performance.now() - t0;
  }

  let disposed = false, weather = 'dusk';
  const nearTris = { sail: triangles(geometries.sail.near), motor: triangles(geometries.motor.near) };
  const farTris = { sail: triangles(geometries.sail.far), motor: triangles(geometries.motor.far) };
  const heroTris = { sail: meshes.sail.hero ? triangles(meshes.sail.hero.geometry) : 0, motor: meshes.motor.hero ? triangles(meshes.motor.hero.geometry) : 0 };
  const dockTris = docks.reduce((n, m) => n + triangles(m.geometry), 0);
  scene.add(group);
  return {
    group,
    plan,
    /** Once per frame: car {x, z} (or anything with x, z); seconds: the drive's clock. */
    update(car, seconds) {
      if (disposed) return;
      if (Number.isFinite(seconds)) uniforms.uHarborTime.value = ((seconds % PERIOD) + PERIOD) % PERIOD;
      const x = car?.x, z = car?.z;
      if (!Number.isFinite(x) || !Number.isFinite(z)) { if (!sorts) sort(0, 0); return; }
      if (!sorts || Math.hypot(x - lastX, z - lastZ) >= budget.rebucketM) sort(x, z);
    },
    /** The swell follows the weather's wave strength (art/presets.js). */
    setWeather(id) {
      const waves = PRESETS[id]?.water?.waves;
      if (Number.isFinite(waves)) { weather = id; uniforms.uHarborWave.value = waveFactor(waves); }
    },
    /** Counts and budgets, for overlays and tests. */
    info() {
      const draws = group.children.filter((m) => m.visible && (m.isInstancedMesh ? m.count > 0 : true)).length;
      return {
        boats: boats.length, sail: byKind.sail.length, motor: byKind.motor.length, ...counts,
        decks: plan.decks.length, gangways: plan.gangways.length, piles: plan.piles.length,
        draws, shadowDraws: castShadows ? ['sail', 'motor'].reduce((n, k) => n + (meshes[k].near.count > 0) + (meshes[k].hero?.count > 0), 0) : 0,
        triangles: {
          boatsNear: meshes.sail.near.count * nearTris.sail + meshes.motor.near.count * nearTris.motor,
          boatsHero: (meshes.sail.hero?.count ?? 0) * heroTris.sail + (meshes.motor.hero?.count ?? 0) * heroTris.motor,
          boatsFar: meshes.sail.far.count * farTris.sail + meshes.motor.far.count * farTris.motor,
          docks: dockTris, piles: plan.piles.length * triangles(pileGeometry),
          perBoat: { sailNear: nearTris.sail, motorNear: nearTris.motor, sailFar: farTris.sail, motorFar: farTris.motor },
        },
        planMs: Math.round(planMs * 10) / 10, sortMs: Math.round(sortMs * 100) / 100, sorts,
        wave: uniforms.uHarborWave.value, weather, nudged: { ...plan.stats.nudged }, dropped: { ...plan.stats.dropped },
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      for (const kind of ['sail', 'motor']) for (const lod of ['near', 'far', 'hero']) { if (!meshes[kind][lod]) continue; meshes[kind][lod].geometry.dispose(); meshes[kind][lod].dispose(); }
      for (const kind of ['sail', 'motor']) meshes[kind].hero?.material.dispose();
      for (const g of Object.values(geometries)) { g.near.dispose(); g.far.dispose(); }
      for (const m of docks) m.geometry.dispose();
      pileGeometry.dispose(); piles.dispose();
      material.dispose(); depthMaterial.dispose(); dockMaterial.dispose(); pileMaterial.dispose();
    },
  };
}
