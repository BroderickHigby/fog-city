// Alamo Square: Postcard Row (the Painted Ladies, 710 to 722 Steiner Street) and the park across the street.
// One call from main.js: createAlamoSquare(scene, world, { quality, ground, terrain }). It returns the city
// footprints the row replaces (main.js hides them near and far with the other replaced buildings).
// Distance tiers use THREE.LOD (the renderer picks them each frame) and the night glow reads the shared
// fcNight uniform, so main.js needs no per-frame or weather hook.
import * as T from 'three';
import { REPLACED_IDS } from './site.mjs';
import { createMaterials } from './materials.js';
import { createRow } from './row.js';
import { createPark } from './park.js';
import { createNeighbours } from './neighbours.js';
import { passCullFor } from '../../src/render/pass-cull.ts';
import { addIceCreamTruck } from '../ice-cream-truck/index.js';
import { createCornerApartments } from './corner-apartments.js';
import { createSteinerLamps } from './steiner-lamps.js';

// Postcard pass: the parked cars on Steiner (main.js adds them to parked.cars before the parked view is built).
export { steinerParkedCars } from './steiner-parked.mjs';

export { REPLACED_IDS };

export function createAlamoSquare(scene, world, { quality = 'high', ground, terrain = ground, clearTreeSite } = {}) {
  const root = new T.Group();
  root.name = 'Alamo Square';
  const shadows = quality !== 'low';
  const materials = createMaterials();
  const started = typeof performance !== 'undefined' ? performance.now() : 0;
  const row = createRow(materials, ground, { shadows });
  root.add(row.object);
  // Trees, benches and bins are culled per instance and per pass at each screen render (src/render/pass-cull.ts).
  const passCull = scene?.isScene ? passCullFor(scene) : null;
  const park = createPark(materials, terrain, ground, { shadows, quality, passCull, clearTreeSite });
  root.add(park.object);
  // v2: the first row of houses on Fulton, Scott and Hayes, facing the park (lighter tier).
  const neighbours = createNeighbours(materials, ground, { shadows });
  root.add(neighbours.group);
  addIceCreamTruck(root, ground); // park-polish: the ice cream truck on Hayes (waterfront/ice-cream-truck/)
  // Postcard pass: the apartment house on the Hayes corner and the cobra lamps on Steiner's park sidewalk.
  const corner = createCornerApartments(materials, ground, { shadows });
  root.add(corner.object);
  const lamps = createSteinerLamps(ground);
  root.add(lamps.group);
  scene.add(root);
  const buildMs = typeof performance !== 'undefined' ? performance.now() - started : 0;
  const info = () => ({
    houses: row.houses, nearTriangles: row.nearTriangles, farTriangles: row.farTriangles, nearDraws: row.nearDraws, farDraws: row.farDraws,
    park: park.info(), neighbours: neighbours.info(), corner: corner.info(), steinerLamps: lamps.info(), buildMs: Math.round(buildMs),
  });
  if (typeof window !== 'undefined') window.__alamoSquare = { info };
  return {
    replacedIds: [...REPLACED_IDS, ...neighbours.ids, ...corner.ids],
    object: root,
    info,
    dispose() {
      root.removeFromParent();
      root.traverse((o) => o.geometry?.dispose());
      for (const m of Object.values(materials)) m.dispose();
      park.dispose();
    },
  };
}
