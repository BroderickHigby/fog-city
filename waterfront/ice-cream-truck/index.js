// The ice cream truck at Alamo Square (park-polish, 2026-11-30). One call from alamo-square/index.js:
// addIceCreamTruck(root, ground). Loads public/models/props/ice-cream-truck.glb once, parks it at the north
// curb of Hayes Street (site.mjs) on the street's slope, and dims its light_* materials by day with the
// shared fcNight uniform (src/render/materials.ts), so it needs no per-frame hook. The queue at its window
// is a park-life group (park-life/places.mjs, activity "icecream-queue").
import * as T from 'three';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { fcUniforms } from '../../src/render/materials.ts';
import { TRUCK_AT, TRUCK_HEADING, AXLES, truckPoint } from './site.mjs';

/** The asphalt stands this far over the ground the game reports (src/render/roads.ts). */
const ROAD_LIFT = 0.14;

function nightOnly(material) {
  material.onBeforeCompile = (s) => {
    s.uniforms.fcNight = fcUniforms.fcNight;
    s.fragmentShader = 'uniform float fcNight;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= smoothstep(0.2, 0.8, fcNight);');
  };
  material.customProgramCacheKey = () => 'ice-cream-truck-night-' + material.name;
}

export function addIceCreamTruck(root, ground) {
  const group = new T.Group();
  group.name = 'Alamo Square ice cream truck';
  root.add(group);
  const info = { loaded: false, triangles: 0 };
  // no model load outside a browser page (the node specs build Alamo Square without assets)
  if (typeof window === 'undefined' || typeof document === 'undefined') return { object: group, info: () => ({ ...info }) };
  createGltfLoader().load(CITY_ASSET_ROOT + 'models/props/ice-cream-truck.glb', (gltf) => {
    const truck = gltf.scene;
    truck.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      info.triangles += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
      for (const m of [o.material].flat()) if (/^light_/.test(m.name)) nightOnly(m);
    });
    // stand on the street: the height between the axles, pitched to the slope of Hayes
    const [fx, fz] = truckPoint(0, AXLES[0]), [bx, bz] = truckPoint(0, AXLES[1]);
    const yf = ground(fx, fz), yb = ground(bx, bz);
    truck.position.set(TRUCK_AT[0], (yf + yb) / 2 + ROAD_LIFT, TRUCK_AT[1]);
    truck.rotation.order = 'YXZ';
    truck.rotation.y = -TRUCK_HEADING;
    truck.rotation.x = Math.atan2(yf - yb, AXLES[1] - AXLES[0]);
    group.add(truck);
    info.loaded = true;
  }, undefined, (e) => console.warn('ice cream truck', e?.message ?? e));
  return { object: group, info: () => ({ ...info }) };
}
