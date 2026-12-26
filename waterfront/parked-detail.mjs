import * as T from 'three';
import { fleetPaint } from './taxi-lighting/fleet-materials.js';
import { SHADE_MARGIN, skyShadeMaterial, skyShadeOn } from './car-finish/sky-shade.mjs';

// Preserve the fleet's baked normal, metal and roughness maps. Never change a
// cached family material: traffic and the vehicle the player takes share it.
export function parkedFinish(source) {
  if (source.name === 'paint') {
    const paint = fleetPaint(source);
    paint.color.setScalar(1);
    return paint;
  }
  if (source.name === 'fleet_glass') {
    const pane = source.clone();
    pane.transparent = true;
    pane.depthWrite = false;
    pane.opacity = .48;
    pane.roughness = .105;
    pane.envMapIntensity = .85;
    if (pane.isMeshPhysicalMaterial) pane.clearcoatRoughness = .12;
    return pane;
  }
  if (source.name === 'interior') {
    const cabin = source.clone();
    cabin.metalness = 0;
    cabin.color.multiplyScalar(1.25);
    return cabin;
  }
  return source;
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
// Above Low the quad's shader works out the shade (car-finish/sky-shade.mjs).
function shadeMap() {
  const w = 64, h = 128, pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    pixels[4 * (y * w + x) + 3] = Math.round(255 * footprint((2*x/(w-1)-1)*1.36, (2*y/(h-1)-1)*1.16));
  }
  const map = new T.DataTexture(pixels, w, h);
  map.minFilter = map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}
export function parkingShade(parent, capacity, sky = skyShadeOn) {
  const map = sky ? null : shadeMap();
  const material = sky ? skyShadeMaterial() : new T.MeshBasicMaterial({
    map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const mesh = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI/2), material, capacity);
  mesh.name = 'parked:contact';
  mesh.count = 0;
  mesh.receiveShadow = sky;
  if (sky) mesh.renderOrder = -1; // before the lamps' light on the road
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  parent.add(mesh);
  const local = new T.Matrix4(), world = new T.Matrix4();
  return {
    mesh,
    place(index, matrix, width, length) {
      if (sky) local.makeScale(width + 2 * SHADE_MARGIN, 1, length + 2 * SHADE_MARGIN);
      else local.makeScale(width * 1.36, 1, length * 1.16);
      local.setPosition(0, .015, 0);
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
      map?.dispose();
    },
  };
}
