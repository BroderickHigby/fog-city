import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { pageQuality } from '../load-time/quality.js';

export const DRIVER_FILE = 'models/crowd/driver.glb';

// Every character costs a phone some 3 MB and a slow frame when it arrives. A phone or tablet at Low casts eight
// (the women first: characterFor() deals the two halves in turn). Their clothes are dyed and printed as everywhere.
const PHONE_CAST = Object.freeze(['Female_Adult_01', 'Female_Adult_03', 'Female_Adult_05', 'Female_Adult_09',
  'Male_Adult_02', 'Male_Adult_04', 'Male_Adult_08', 'Male_Adult_12'].map(name => `models/crowd/${name}.glb`));
export const castFor = handheld => (handheld ? PHONE_CAST : CROWD_FILES);
/** The characters this page draws: walkers and passengers, park visitors, race fans. */
export const CAST = castFor(pageQuality.handheld);
export const RIDER_FILES = Object.freeze(CAST.filter(file => file !== 'models/crowd/Male_Adult_10.glb'));
/** Race Dax's own body (waterfront/race): the crowd's Male_Adult_06 with 1024 px colour maps (assets/imports/rocketbox-crowd/dax.py). */
export const DAX_FILE = 'models/crowd/dax.glb';
