// The Golden Gate Bridge's roadway lamps seen from the shore. The model's lamp glass is .3 m across: from the Marina
// that is a tenth of a pixel, so at night the whole deck went dark between the lit towers. This adds one round glow
// for each lamp the model has (one draw call, one 16 px picture), shown at night only (`nightLight`, src/render/lights.ts).
import * as THREE from 'three';

/** Lamp glow: amber, `size` px at 900 m, never under `min` or over `max` times that. */
export const ROAD_LAMPS = Object.freeze({ color: '#ffb45e', size: 6, min: 0.4, max: 1.8 });

/** The centers of the lamps in a mesh of many small lamp shapes: corners less than `gap` metres apart are one lamp. */
export function lampCenters(position, gap = 2) {
  const lamps = [], cells = new Map(), key = (x, z) => `${Math.round(x / 8)},${Math.round(z / 8)}`;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    let lamp = null;
    for (let a = -1; a <= 1 && !lamp; a++) for (let b = -1; b <= 1 && !lamp; b++) {
      lamp = cells.get(key(x + a * 8, z + b * 8))?.find((l) => Math.hypot(l.x - x, l.z - z) < gap) ?? null;
    }
    if (!lamp) {
      lamp = { x, z, min: [x, y, z], max: [x, y, z] };
      const k = key(x, z);
      cells.set(k, [...(cells.get(k) ?? []), lamp]);
      lamps.push(lamp);
    }
    [x, y, z].forEach((v, n) => { lamp.min[n] = Math.min(lamp.min[n], v); lamp.max[n] = Math.max(lamp.max[n], v); });
  }
  return lamps.map((l) => l.min.map((v, n) => (v + l.max[n]) / 2));
}

function halo() {
  const n = 16, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.hypot(x + .5 - n / 2, y + .5 - n / 2) / (n / 2);
    data.set([255, 255, 255, Math.round(255 * (r < .3 ? 1 : r < 1 ? .5 * ((1 - r) / .7) ** 2 : 0))], (y * n + x) * 4);
  }
  const picture = new THREE.DataTexture(data, n, n);
  picture.magFilter = THREE.LinearFilter;
  picture.needsUpdate = true;
  return picture;
}

/** Add the lamp glow to a loaded bridge model. Returns the number of lamps (0 when the model has no lamp mesh). */
export function addRoadLamps(model) {
  if (!model || model.userData.ggLamps) return model?.userData.ggLamps ?? 0;
  let glass = null;
  model.traverse((o) => { if (!glass && o.isMesh && /^light_bridge_lamp/.test(o.material?.name ?? '')) glass = o; });
  if (!glass) return 0;
  const lamps = lampCenters(glass.geometry.getAttribute('position')), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(lamps.flat(), 3));
  g.computeBoundingSphere();
  const m = new THREE.PointsMaterial({
    name: 'gg-road-lamps', color: ROAD_LAMPS.color, map: halo(), size: ROAD_LAMPS.size, sizeAttenuation: false,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('gl_PointSize = size;',
      `gl_PointSize = clamp( size * 900.0 / max( 1.0, - mvPosition.z ), ${ROAD_LAMPS.min.toFixed(2)} * size, ${ROAD_LAMPS.max.toFixed(2)} * size );`);
  };
  m.customProgramCacheKey = () => 'gg-road-lamps-v1';
  const points = new THREE.Points(g, m);
  points.name = 'gg-road-lamps';
  points.userData.nightLight = true;
  points.visible = false;
  // Beside the lamp glass, or its night-only node would be a second switch over this one.
  glass.updateWorldMatrix(true, false);
  model.updateWorldMatrix(true, false);
  points.matrix.copy(model.matrixWorld).invert().multiply(glass.matrixWorld);
  points.matrix.decompose(points.position, points.quaternion, points.scale);
  model.add(points);
  return (model.userData.ggLamps = lamps.length);
}
