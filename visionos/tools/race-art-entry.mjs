// What capture-race-art.mjs runs in a browser page: three.js, the web game's own NOS bottle view
// (waterfront/race/pickups-view.js) and its waypoints view (waterfront/race/waypoints-view.js),
// bundled as window.FogCityRaceArt.
import * as T from 'three';
import { createPickupsView } from '../../waterfront/race/pickups-view.js';
import { createWaypoints } from '../../waterfront/race/waypoints-view.js';

export { T, createPickupsView, createWaypoints };
