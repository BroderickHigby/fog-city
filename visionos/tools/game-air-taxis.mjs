// The electric air taxis as the web game builds them: waterfront/air-taxis/model.js buildFleet,
// run in Node as it stands (its InstancedMeshes made and never drawn), for their shapes and
// finishes: the far and near bodies in each livery (vertex-coloured, one standard material), the
// navigation lamps (vertex-coloured, unlit) and the six propeller discs (one translucent picture
// the fleet turns, made from code). The full fleet, as the drive draws it (not the low one).
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { buildFleet } from '../../waterfront/air-taxis/model.js';

const root = new URL('../../', import.meta.url);
export const AIR_TAXIS_FILE = 'waterfront/air-taxis/index.js';
export const AIR_TAXIS_MODEL_FILE = 'waterfront/air-taxis/model.js';
export const airTaxisText = () => readFileSync(new URL(AIR_TAXIS_FILE, root), 'utf8');
export const airTaxisModelText = () => readFileSync(new URL(AIR_TAXIS_MODEL_FILE, root), 'utf8');

/** The fleet's batches in the order buildFleet adds them: the far bodies, the near bodies (each by livery), the lamps, the discs. */
export const AIR_TAXI_BATCHES = Object.freeze(['far-0', 'far-1', 'near-0', 'near-1', 'lamps', 'props']);

/**
 * { batches: [{ name, mesh }], fleet }: buildFleet(false)'s instanced meshes by name, each checked
 * to be what the scene's export of it assumes (bodies plainly vertex-coloured in one standard
 * material, the lamps vertex-coloured and unlit, the discs one picture, unlit and see-through).
 */
export function gameAirTaxis() {
  const fleet = buildFleet(false);
  const meshes = fleet.root.children;
  if (meshes.length !== AIR_TAXI_BATCHES.length) throw new Error(`model.js's fleet has ${meshes.length} batches now, not ${AIR_TAXI_BATCHES.length}`);
  const batches = AIR_TAXI_BATCHES.map((name, i) => ({ name, mesh: meshes[i] }));
  for (const { name, mesh } of batches) {
    const m = mesh.material, a = mesh.geometry.attributes;
    if (!mesh.isInstancedMesh) throw new Error(`model.js's ${name} is not an instanced batch now`);
    if (name === 'props') {
      if (!m.isMeshBasicMaterial || !m.map?.isDataTexture || !m.transparent || m.side !== T.DoubleSide || !a.uv) throw new Error('model.js\'s propeller discs are not one translucent picture now');
    } else if (name === 'lamps') {
      if (!m.isMeshBasicMaterial || !m.vertexColors || m.map || !a.color) throw new Error('model.js\'s lamps are not plainly vertex-coloured now');
    } else if (!m.isMeshStandardMaterial || !m.vertexColors || m.map || !a.color || !a.normal || m.color.getHexString() !== 'ffffff') {
      throw new Error(`model.js's ${name} body is not plainly vertex-coloured now`);
    }
  }
  return { batches, fleet };
}
