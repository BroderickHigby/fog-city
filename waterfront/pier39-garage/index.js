// The Pier 39 parking garage (2550 Powell Street, across The Embarcadero from Pier 39).
// The building is a landmark model (content/landmarks.json "pier39-garage", drawn by
// assets/blender/models/pier39_garage.py) that replaces the garage piece of the combined Pier 39
// record. This layer adds what the model leaves out, once the landmark is in the scene:
//  - the parked cars on every deck and the roof, from the stall list in the model's extras, as two
//    instanced stand-in draws culled per instance and per pass (src/render/pass-cull.ts);
//  - the far tier (public/models/pier39-garage_far.glb, under 3,000 triangles) past 900 m;
//  - the far tier's lit decks at night (the near model's light_* materials follow the city's
//    NightLights like every landmark).
// One call from main.js each frame: pier39Garage(scene, eye). It looks for the landmark at most
// every 0.5 s until it has loaded, and then only measures a distance.
import * as T from 'three';
import { findLandmark } from '../city/find-landmark.mjs';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { fcUniforms } from '../../src/render/materials.ts';
import { cullStaticInstances, passCullFor } from '../../src/render/pass-cull.ts';
import { LIGHT_NIGHT_INTENSITY } from '../../src/render/lights.ts';
import { keepsParked } from '../parked-share.mjs';
import { CARS_M, FAR_FROM_M, FAR_TO_M, LANDMARK_NAME, parkedPlacements, standInCar } from './parked.mjs';

let state = null;
// Parts that sit under a deck: their shadows fall only where a slab already shades, so they cast none.
const NO_SHADOW = new Set(['light_tower_flood.001', 'pier39_garage_concrete_inner', 'pier39_garage_stencil', 'pier39_garage_blue_paint',
  'pier39_garage_galvanised', 'pier39_garage_chain_link', 'pier39_garage_white_planters', 'light_bridge_lamp.001']);

function carMeshes(scene, root, model) {
  const extras = model.userData ?? {};
  const cars = parkedPlacements(extras).filter((c, i) => keepsParked(`garage-${i}`)); // (no parked cars today: parked-share.mjs)
  if (!cars.length) return [];
  const source = standInCar();
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(source.positions, 3));
  geometry.setAttribute('normal', new T.BufferAttribute(source.normals, 3));
  geometry.setAttribute('color', new T.BufferAttribute(source.grey, 3));
  geometry.computeBoundingSphere();
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.2 });
  material.name = 'pier39_garage_parked_cars';
  root.updateWorldMatrix(true, true);
  const base = model.matrixWorld;
  const local = new T.Matrix4(), turn = new T.Matrix4(), size = new T.Matrix4(), color = new T.Color();
  const meshes = [];
  const passCull = scene.isScene ? passCullFor(scene) : null;
  for (const roof of [false, true]) {
    const own = cars.filter((c) => c.roof === roof);
    if (!own.length) continue;
    const mesh = new T.InstancedMesh(geometry, material, own.length);
    mesh.name = roof ? 'Pier 39 garage roof cars' : 'Pier 39 garage deck cars';
    own.forEach((c, i) => {
      local.makeTranslation(c.x, c.y, c.z).multiply(turn.makeRotationY(c.yaw)).multiply(size.makeScale(1, 0.55 + 0.5 * c.scale, c.scale));
      mesh.setMatrixAt(i, local.premultiply(base));
      mesh.setColorAt(i, color.set(c.color).multiplyScalar(c.shade));
    });
    mesh.count = own.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    // Under a deck a car never shades the street; on the roof it does.
    mesh.castShadow = roof;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    if (passCull) cullStaticInstances(mesh, passCull);
    meshes.push(mesh);
  }
  return meshes;
}

function loadFar(s) {
  s.farLoading = true;
  createTileLoader().loadAsync(CITY_ASSET_ROOT + (s.farUrl ?? 'models/pier39-garage_far.glb')).then((gltf) => {
    const far = gltf.scene;
    far.name = LANDMARK_NAME + ' far';
    far.position.copy(s.root.position);
    far.quaternion.copy(s.root.quaternion);
    far.scale.copy(s.root.scale);
    far.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      for (const m of [o.material].flat()) if (m?.name?.startsWith('light_')) s.farLights.push(m);
    });
    (s.root.parent ?? s.scene).add(far);
    s.far = far;
  }).catch((err) => console.warn('[pier39-garage] far tier', err));
}

/** State for tests and pictures (the page exposes it as globalThis.__pier39Garage). */
export function pier39GarageInfo() {
  const s = state;
  if (!s) return { found: false };
  return {
    found: Boolean(s.root), cars: s.cars.map((m) => ({ name: m.name, count: m.count, visible: m.visible })),
    far: Boolean(s.far), useFar: s.useFar, modelVisible: s.root ? s.root.visible : false,
  };
}
if (typeof globalThis !== 'undefined') globalThis.__pier39Garage = pier39GarageInfo;

/** Per frame: find the landmark, then swap the far tier by distance and keep the cars in range. */
export function pier39Garage(scene, eye) {
  if (!scene || !eye) return;
  if (!state || state.scene !== scene) state = { scene, root: null, nextLook: 0, cars: [], far: null, farLoading: false, useFar: false, farLights: [], night: -1 };
  const s = state;
  if (!s.root) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now < s.nextLook) return;
    s.nextLook = now + 500;
    const root = findLandmark(scene, LANDMARK_NAME);
    if (!root) return;
    s.root = root;
    root.traverse((o) => { if (o.isMesh && NO_SHADOW.has(o.name)) o.castShadow = false; });
    const model = root.children.find((c) => Array.isArray(c.userData?.parkedCars)) ?? root;
    s.farUrl = model.userData?.far;
    s.cars = carMeshes(scene, root, model);
  }
  const p = s.root.position;
  const d = Math.hypot(eye.x - p.x, eye.y - p.y, eye.z - p.z);
  s.useFar = s.useFar ? d > FAR_TO_M : d > FAR_FROM_M;
  if (s.useFar && !s.far && !s.farLoading) loadFar(s);
  const swap = s.useFar && Boolean(s.far);
  s.root.visible = !swap;
  if (s.far) s.far.visible = swap;
  const carsOn = !swap && d < CARS_M;
  for (const m of s.cars) m.visible = carsOn;
  const night = fcUniforms.fcNight.value;
  if (s.far && Math.abs(night - s.night) > 0.01) {
    s.night = night;
    for (const m of s.farLights) m.emissiveIntensity = (LIGHT_NIGHT_INTENSITY.light_office_glass ?? 0.82) * night;
  }
}
