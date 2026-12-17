// What capture-playground-badges.mjs runs in a browser page: three.js and the web game's own
// playground markers (waterfront/playground/view.js), bundled as window.FogCityPlaygroundBadges.
import * as T from 'three';
import { createPlaygroundView } from '../../waterfront/playground/view.js';

export { T, createPlaygroundView };
