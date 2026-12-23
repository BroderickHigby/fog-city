// The web game's building material, as waterfront/city.js makes it, for capture-facades.mjs to run
// in Chromium: createCityMaterials (city/surface.js), then the facade kit and the window atlas
// wrapping the same shared building material, with the shared shader uniforms; and city-air's
// wrap (waterfront/city-air/shaders.js installCityAir, which city.js puts round them last) for the check
// of the wall repaint facade-styles.mjs carries in each building's finish.
import * as T from 'three';
import { createCityMaterials, WEATHER_LOOKS } from '../../waterfront/city/surface.js';
import { fcUniforms } from '../../src/render/materials.ts';
import { loadFacadeTextures } from '../../src/render/facade-textures.ts';
import { loadWindowAtlas } from '../../src/render/window-atlas.ts';
import { setGpuMaterialsEnabled } from '../../src/render/node-materials.ts';
import { installCityAir } from '../../waterfront/city-air/shaders.js';

export { T, createCityMaterials, WEATHER_LOOKS, fcUniforms, loadFacadeTextures, loadWindowAtlas, setGpuMaterialsEnabled, installCityAir };
