// gg-air: the Golden Gate's water and south shore from the air (brief golden-gate-air-800).
//   deck.js          lanes, sidewalks, median barrier and traffic on the bridge roadway
//   presidio-canopy  the cypress and gum roof of the bluff above Fort Point (baked by
//                    make-presidio-canopy.mjs, grown by golden-gate-set/planting.js)
//   stream-lead.js   high cameras stream the tiles they look at (hooked in city.js)
// The bay's water, boats and wakes are bay-water's (waterfront/bay-water); gg-air's edits there are
// the fleet lanes, the wake foam, the strait tint, the silt and the whitecaps.
// golden-gate-set/index.js calls finishBridgeAir(model) for the bridge model.
import { createPlanting } from '../golden-gate-set/planting.js';
import canopy from './presidio-canopy.json' with { type: 'json' };
import { dressGoldenGateDeck } from './deck.js';
import { inBridgeWay } from '../presidio/bridge-way.mjs';

export const CANOPY_NAME = 'Presidio bluff canopy';

function param(name) {
  try { return new URLSearchParams(globalThis.location?.search ?? '').get(name); } catch { return null; }
}

/** The bluff's canopy as a planting group in world metres. */
export function createPresidioCanopy(data = canopy) {
  // (none in the way of the bridge's approach, where the heist's road goes)
  const clear = Object.fromEntries(Object.entries(data).map(([kind, rows]) => [kind, Array.isArray(rows?.[0]) ? rows.filter(([x, , z]) => !inBridgeWay(x, z)) : rows]));
  const group = createPlanting(clear);
  group.name = CANOPY_NAME;
  return group;
}

/** Finish the bridge landmark model: roadway dressing and the bluff canopy (once). */
export function finishBridgeAir(model) {
  const out = { deck: dressGoldenGateDeck(model), canopy: false };
  if (param('ggCanopy') !== '0' && !model.getObjectByName(CANOPY_NAME)) {
    // The canopy is baked in world metres: undo the model's own placement (as golden-gate-set does for Sutro).
    const group = createPresidioCanopy();
    model.updateMatrix();
    group.applyMatrix4(model.matrix.clone().invert());
    model.add(group);
    out.canopy = group.userData.stats;
  }
  return out;
}
