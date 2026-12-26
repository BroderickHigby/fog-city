// Real halls where the city's generator had drawn homes: the Pier 70 shipyard and the Japan Center.
import { lotSiteSteps } from '../crissy-buildings/index.js';
import { PIER_70, PIER_70_PARTS } from './pier-70.mjs';
import { JAPAN_CENTER, JAPAN_CENTER_PARTS } from './japan-center.mjs';

export const pier70Steps = (scene, world, { quality } = {}) => lotSiteSteps(scene, world, { quality, lots: PIER_70, parts: PIER_70_PARTS });
export const japanCenterSteps = (scene, world, { quality } = {}) => lotSiteSteps(scene, world, { quality, lots: JAPAN_CENTER, parts: JAPAN_CENTER_PARTS });
