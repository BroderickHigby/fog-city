// What capture-streetcar-signs.mjs runs in a browser page: three.js and the web game's streetcar
// model (waterfront/streetcar/model.js signTexture), bundled as window.FogCityStreetcarSigns.
import * as T from 'three';
import { signTexture } from '../../waterfront/streetcar/model.js';

export { T, signTexture };
