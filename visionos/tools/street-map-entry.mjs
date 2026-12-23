// What capture-street-map.mjs runs in a browser page: the web game's street map
// (waterfront/street-map.js createStreetMap over src/ui/map-atlas.ts) and the core's reading of
// tools/export-map.mjs's record, bundled as window.FogCityStreetMap.
import { createStreetMap } from '../../waterfront/street-map.js';
import { restoreMapGeography } from '../core/street-map.mjs';

export { createStreetMap, restoreMapGeography };
