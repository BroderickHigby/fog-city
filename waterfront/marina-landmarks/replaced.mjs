// The DataSF building records the Marina landmarks replace, without their builders, so the start's
// script can hide those buildings while the landmarks' code loads after the first frame
// (load-time T2, 2026-12-14; main.js reads REPLACED_BUILDINGS at the start).
import { AQUATIC_IDS } from '../aquatic-park/site.mjs';
import { SHORE_REPLACES } from './shore-sites.mjs';
import { PIER_SHEDS, STOREHOUSE_REPLACES, BUILDING_A, GROCERY, CLUBHOUSE, FIELDHOUSE } from './sites.mjs';

export const HARBOR_OFFICE_ID = '201006.0153126';
export const UPPER_MASON_IDS = ['201006.0001581','201006.0013199','201006.0002172','201006.0002172-tower'];

/** DataSF building records each landmark replaces in the city render. */
export const REPLACED_BUILDINGS = Object.freeze([
  HARBOR_OFFICE_ID,
  ...PIER_SHEDS.flatMap((p) => p.replaces),
  ...STOREHOUSE_REPLACES,
  ...BUILDING_A.replaces,
  ...UPPER_MASON_IDS,
  ...AQUATIC_IDS,
  ...GROCERY.replaces,
  ...CLUBHOUSE.replaces,
  ...FIELDHOUSE.replaces,
  ...Object.keys(SHORE_REPLACES),
]);
