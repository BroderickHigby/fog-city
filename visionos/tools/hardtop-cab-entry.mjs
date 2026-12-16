// What capture-hardtop-cab.mjs runs in a browser page: three.js with its glTF loader and exporter,
// and the web game's own parts of the hard-top taxi (waterfront/taxi-lighting: the lamps, the roof
// sign's faces and the fleet numbers; cab-glass.js; taxi-lighting/lens.js), bundled as
// window.FogCityHardtop. vehicle.js's own lines are run from its source text in the page.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { createTaxiLighting, setLampWeather } from '../../waterfront/taxi-lighting/index.js';
import { finishGlass } from '../../waterfront/cab-glass.js';
import { fitHeadlight } from '../../waterfront/taxi-lighting/lens.js';

export { T, GLTFLoader, GLTFExporter, createTaxiLighting, setLampWeather, finishGlass, fitHeadlight };
