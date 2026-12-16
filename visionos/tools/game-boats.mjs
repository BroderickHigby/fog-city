// The Bay's boats as the web game builds them: waterfront/bay-water/boats.js createBoats, run in
// Node as it stands (its InstancedMeshes made and never drawn), for their shapes and finishes:
// the ferry (waterfront/ferries/model.js, the 41 m catamaran, also the one at the Ferry Building's
// float), the container ship, the harbor's sloop and its sails on either tack, and the motor
// launch (waterfront/harbor/models.js). Every face is coloured by its vertices.
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { createBoats } from '../../waterfront/bay-water/boats.js';

const root = new URL('../../', import.meta.url);
export const BOATS_FILE = 'waterfront/bay-water/boats.js';
export const FERRIES_FILE = 'waterfront/ferries/index.js';
export const boatsText = () => readFileSync(new URL(BOATS_FILE, root), 'utf8');
export const ferriesText = () => readFileSync(new URL(FERRIES_FILE, root), 'utf8');

/** The view's meshes in the order the scene keeps them: [name, boats.js mesh key]. */
export const BOAT_MESHES = Object.freeze([['ferry', 'ferry'], ['ship', 'ship'], ['sail', 'sail'], ['sails-port', 'sailsPort'], ['sails-starboard', 'sailsStarboard'], ['motor', 'motor']]);

/**
 * { meshes: [{ name, geometry, finish: { name, roughness, metalness, doubleSided } }], triangles }:
 * each of the view's instanced meshes' geometry and material, as createBoats makes them.
 */
export function gameBoats() {
  const boats = createBoats();
  const meshes = BOAT_MESHES.map(([name, key]) => {
    const mesh = boats.meshes[key];
    if (!mesh) throw new Error(`boats.js has no ${key} mesh now`);
    const m = mesh.material;
    if (!m.isMeshStandardMaterial || !m.vertexColors || m.map) throw new Error(`boats.js's ${key} is not plainly vertex-coloured now`);
    if (!mesh.geometry.attributes.color || !mesh.geometry.attributes.normal) throw new Error(`boats.js's ${key} has no colours or normals now`);
    return { name, geometry: mesh.geometry, finish: { name: m.name || 'bay-ferry', roughness: m.roughness, metalness: m.metalness, doubleSided: m.side === T.DoubleSide, colour: m.color.getHexString() } };
  });
  return { meshes, triangles: boats.triangles };
}
