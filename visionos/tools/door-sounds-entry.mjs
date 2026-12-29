// What capture-door-sounds.mjs runs in a browser page: the web game's own street audio
// (waterfront/street-audio.js), bundled as window.FogCityDoorSounds.
export { createStreetAudio } from '../../waterfront/street-audio.js';
// (and the game's sound bank, whose clips a capture may keep only one of)
export { soundBank } from '../../waterfront/sound-bank.mjs';
