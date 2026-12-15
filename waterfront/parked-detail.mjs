import * as T from 'three';
import { fleetPaint } from './taxi-lighting/fleet-materials.js';

// Preserve the fleet's baked normal, metal and roughness maps. Never change a
// cached family material: traffic and the vehicle the player takes share it.
export function parkedFinish(source) {
  if (source.name === 'paint') {
    const paint = fleetPaint(source);
    paint.color.setScalar(1);
    return paint;
  }
  if (source.name === 'fleet_glass') return fleetGlass(source);
  if (source.name === 'interior') {
    const cabin = source.clone();
    cabin.metalness = 0;
    cabin.color.multiplyScalar(1.25);
    return cabin;
  }
  return source;
}

// Car glass (parked, traffic and kerb cars, and the street car a player drives) as a thin pane: it mirrors
// the street and sky as both its faces do (Schlick Fresnel: about 8 % head on, far more at a grazing angle,
// so a windscreen shows the sky and a side window stays dark) and lets `transmit` of the cabin show through.
// Normal blending scales what the shader returns by the opacity, so the mirror is raised by 1 / opacity to
// come out at that strength, and it follows the scene's own reflection level (weather, night: paneLight).
// Same shader program as before: only opacity, roughness and the env intensity change.
export const PANE = Object.freeze({ transmit: .45, roughness: .05, faces: 2 });

/** The mirror gain of a pane: its faces over its opacity (a clear coat is already the second face). */
export function paneMirror(pane) {
  const faces = pane.isMeshPhysicalMaterial && pane.clearcoat > 0 ? PANE.faces - 1 : PANE.faces;
  return faces / pane.opacity;
}

/** A pane from a car's glass material (a clone: the source is shared by every car of its family). */
export function fleetGlass(source) {
  return finishPane(source.clone());
}

/** Give `pane` the glass finish in place. */
export function finishPane(pane) {
  pane.transparent = true;
  pane.depthWrite = false;
  pane.opacity = 1 - PANE.transmit;
  pane.roughness = PANE.roughness;
  if (pane.isMeshPhysicalMaterial) pane.clearcoatRoughness = PANE.roughness;
  pane.userData.fcPaneMirror = paneMirror(pane);
  return pane;
}

/**
 * The pane's reflection level from the scene being drawn. A material with its own envMap reads
 * envMapIntensity, not scene.environmentIntensity, so the scene's level (the weather's, dimmed at
 * night) is copied here times the pane's mirror gain. A draw of a scene without an environment
 * (a picture of one part) leaves the pane as it was, so its shader never changes.
 */
export function paneLight(pane, scene) {
  if (!scene?.environment) return;
  if (pane.envMap !== scene.environment) pane.envMap = scene.environment;
  pane.envMapIntensity = (scene.environmentIntensity ?? 1) * (pane.userData.fcPaneMirror ?? 1);
}

/** Keep the glass of `mesh` at the scene's reflection level at each draw (its other hooks run first). */
export function followSceneLight(mesh) {
  const before = mesh.onBeforeRender;
  mesh.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    before.call(this, renderer, scene, camera, geometry, material, group);
    if (material?.userData?.fcPaneMirror) paneLight(material, scene);
  };
  mesh.userData.passCullSafe = true; // (the hook only matters when the mesh is drawn: src/render/pass-cull.ts)
  return mesh;
}

// In units of half the body width and length. A broad soft penumbra under
// the chassis fades into four much denser patches where the tyres meet asphalt.
export function footprint(x, z) {
  const edge = Math.hypot(Math.max(0, Math.abs(x) - .68) / .65, Math.max(0, Math.abs(z) - .62) / .52);
  const patch = Math.hypot((Math.abs(x) - .85) / .33, (Math.abs(z) - .61) / .18);
  const fade = r => 1 - T.MathUtils.smoothstep(r, .05, 1);
  return .41 * fade(edge) + .38 * fade(patch);
}

// One small alpha texture, one instanced draw per parking system. Matrix
// indices stay coupled to the parked slots even during a physics shove.
export function parkingShade(parent, capacity) {
  const w = 64, h = 128, pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    pixels[4 * (y * w + x) + 3] = Math.round(255 * footprint((2*x/(w-1)-1)*1.36, (2*y/(h-1)-1)*1.16));
  }
  const map = new T.DataTexture(pixels, w, h);
  map.minFilter = map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  const material = new T.MeshBasicMaterial({
    map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const mesh = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI/2), material, capacity);
  mesh.name = 'parked:contact';
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  parent.add(mesh);
  const local = new T.Matrix4(), world = new T.Matrix4();
  return {
    mesh,
    place(index, matrix, width, length) {
      local.makeScale(width * 1.36, 1, length * 1.16).setPosition(0, .015, 0);
      mesh.setMatrixAt(index, world.multiplyMatrices(matrix, local));
      mesh.instanceMatrix.needsUpdate = true;
    },
    finish(count) {
      mesh.count = count;
      mesh.visible = count > 0;
    },
    dispose() {
      mesh.removeFromParent();
      mesh.dispose();
      mesh.geometry.dispose();
      material.dispose();
      map.dispose();
    },
  };
}

// The parked cars and the moving traffic share one contact-shade draw per scene, so the traffic's shade
// adds no draw where parked cars are shaded. Each owner keeps the matrices it placed; the shared buffer
// holds every owner's used ones in turn, and only that part is uploaded when an owner finishes.
const fleetShades = new WeakMap();
/** A parkingShade-like owner of `capacity` slots in the scene's shared contact shade. */
export function fleetShade(parent, capacity) {
  let pool = fleetShades.get(parent);
  if (!pool) fleetShades.set(parent, (pool = { shade: null, owners: [] }));
  const owner = { matrices: new Float32Array(capacity * 16), used: 0 };
  pool.owners.push(owner);
  // (re)made with room for every owner: the views claim theirs as they are made, before a car is drawn
  const before = pool.shade;
  pool.shade = parkingShade(parent, pool.owners.reduce((n, o) => n + o.matrices.length / 16, 0));
  before?.dispose();
  const compose = () => {
    const out = pool.shade.mesh.instanceMatrix;
    let n = 0;
    for (const o of pool.owners) {
      out.array.set(o.matrices.subarray(0, o.used * 16), n * 16);
      n += o.used;
    }
    if (n) {
      out.clearUpdateRanges();
      out.addUpdateRange(0, n * 16); // (a range of 0 would upload the whole buffer)
      out.needsUpdate = true;
    }
    pool.shade.finish(n);
  };
  compose();
  const local = new T.Matrix4(), world = new T.Matrix4();
  return {
    get mesh() { return pool.shade.mesh; },
    place(index, matrix, width, length) {
      local.makeScale(width * 1.36, 1, length * 1.16).setPosition(0, .015, 0);
      world.multiplyMatrices(matrix, local).toArray(owner.matrices, index * 16);
    },
    finish(count) {
      owner.used = Math.min(count, capacity);
      compose();
    },
  };
}
