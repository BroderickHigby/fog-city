// What Twin Peaks changes in the world a car meets: the outcrops stop it, and the survey's 81-foot "building" at the
// lookout (a radio mast, read from the air as a solid block) is a low radio house with a mast on it (index.js).
import data from './hill.json' with { type: 'json' };
import { rockColliders as hillRocks } from '../wild-hill/site.mjs';

export const RADIO_HOUSE = '201006.0156289', RADIO_ROOF_M = 4.2;

export const rockColliders = () => hillRocks('twin-peaks', data.rocks);
/** The radio house as tall as it is, for the drawing and the world. */
export const lowRadioHouse = (tile) => (tile.buildings.some((b) => b.id === RADIO_HOUSE)
  ? { ...tile, buildings: tile.buildings.map((b) => (b.id === RADIO_HOUSE ? { ...b, topY: b.baseY + RADIO_ROOF_M } : b)) } : tile);
