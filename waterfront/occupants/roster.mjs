import { CROWD_FILES } from '../../src/render/crowd-humans.ts';

export const DRIVER_FILE = 'models/crowd/Male_Adult_10.glb';
export const RIDER_FILES = Object.freeze(CROWD_FILES.filter(file => file !== DRIVER_FILE));
/** Race Dax's own body (waterfront/race): the crowd's Male_Adult_06 with 1024 px colour maps (assets/imports/rocketbox-crowd/dax.py). */
export const DAX_FILE = 'models/crowd/dax.glb';
