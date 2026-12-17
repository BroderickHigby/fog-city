// The page side of capture-landforms.mjs: the game's own atmosphere, look and landforms modules,
// loaded through Vite so they share one copy of three, handed to the capture on window.
import * as T from 'three';
import { createAtmosphere } from '../../waterfront/atmosphere.js';
import { installAir } from '../../waterfront/look/air.js';
import { lookSettings, weatherLook, airLook } from '../../waterfront/look/settings.js';
import { applyDay } from '../../waterfront/look/day.js';
import { PRESETS } from '../../waterfront/art/presets.js';
import { LANDMASSES, buildLandGeometry } from '../../waterfront/art/landforms.js';

window.__landBake = { T, createAtmosphere, installAir, lookSettings, weatherLook, airLook, applyDay, PRESETS, LANDMASSES, buildLandGeometry };
