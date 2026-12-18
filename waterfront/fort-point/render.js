// Fort Point in the city renderer: the drawn model plus the two hooks that retire the baked
// GIS meshes it replaces. city.js owns the streamer and the far layer; it passes their hooks in.
import { FRAME, FLOOR_Y, FORT_POINT_SOURCE_IDS, FORT_POINT_SOURCE_RECORDS } from './site.mjs';
import { createFortPointModel, disposeFortPointMaterials } from './model.js';
import { FORT_POINT } from './index.mjs';
import { fortPointArmour } from '../golden-gate-set/riprap.js';

/**
 * Add Fort Point to `parent` and retire the baked records it replaces.
 *  - hide(ids): the streamer's hideBuildings (city.js `hide`). Hides the baked near meshes and
 *    the near building detail of 201006.0000856 and its "-tower", in loaded and later tiles.
 *  - farSources: the array city.js passes to filterLandmarkHulls (`landmarkSources`). The two
 *    source records are pushed before the far skyline starts, so the far cells drop them too.
 *  - onModel(group): optional, e.g. city.js setShadows or lights.track.
 * Returns { group, info(), dispose() }.
 */
export function attachFortPoint({ parent, hide, farSources, onModel } = {}) {
  if (!parent || typeof parent.add !== 'function') throw new TypeError('attachFortPoint: parent must be a THREE.Object3D');
  const group = createFortPointModel();
  group.position.set(FRAME.origin[0], FLOOR_Y, FRAME.origin[1]);
  group.updateMatrixWorld(true);
  parent.add(group);
  const armour = fortPointArmour(FORT_POINT_SOURCE_RECORDS[0].footprint);
  parent.add(armour.rocks, armour.foam);
  if (typeof hide === 'function') hide([...FORT_POINT_SOURCE_IDS]);
  if (Array.isArray(farSources)) {
    for (const r of FORT_POINT_SOURCE_RECORDS) if (!farSources.some((s) => s.id === r.id)) farSources.push(r);
  }
  onModel?.(group);
  let disposed = false;
  return {
    group,
    info() {
      return { id: FORT_POINT.id, name: FORT_POINT.name, replaces: [...FORT_POINT_SOURCE_IDS], ...group.userData.stats, disposed };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      armour.rocks.removeFromParent(); armour.foam.removeFromParent();
      for (const mesh of group.children) mesh.geometry?.dispose();
      disposeFortPointMaterials();
    },
  };
}

export { createFortPointModel };
