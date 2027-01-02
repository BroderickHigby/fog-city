// What capture-loop-sounds.mjs runs in a browser page: the web game's own player of the loops' cues
// (waterfront/loop-sounds/voices.js createVoices) and every score the cues are made of (score.mjs SCORES),
// bundled as window.FogCityLoopSounds.
export { createVoices } from '../../waterfront/loop-sounds/voices.js';
export { SCORES, CUE_IDS } from '../../waterfront/loop-sounds/score.mjs';
