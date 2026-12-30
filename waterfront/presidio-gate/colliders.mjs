// The Lombard Gate's solid parts in the collision world (world.mjs prepareWorld adds them to their tile).
import data from './gate.json' with { type: 'json' };
import { gateFootprints } from './build.mjs';
import { ORIGIN } from './site.mjs';

export const GATE_TILE = 't' + Math.floor(ORIGIN[0] / 500) + '_' + Math.floor(ORIGIN[1] / 500);
export const gateColliders = () => gateFootprints(data.ground).map((c) => ({ ...c, id: 'presidio-lombard-gate:' + c.id }));

export function addPresidioGate(tile) {
  if (tile.tileId !== GATE_TILE || tile.buildings.some((b) => b.id.startsWith('presidio-lombard-gate:'))) return tile;
  return { ...tile, buildings: [...tile.buildings, ...gateColliders()] };
}
