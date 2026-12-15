// What capture-race-art.mjs runs in a browser page: three.js and the web game's own NOS bottle view
// (waterfront/race/pickups-view.js), bundled as window.FogCityRaceArt.
import * as T from 'three';
import { createPickupsView } from '../../waterfront/race/pickups-view.js';

export { T, createPickupsView };
