import { CROWD_FILES } from '../../src/render/crowd-humans.ts';

export const DRIVER_FILE = 'models/crowd/Male_Adult_10.glb';
export const RIDER_FILES = Object.freeze(CROWD_FILES.filter(file => file !== DRIVER_FILE));
