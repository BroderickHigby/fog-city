// What capture-cable-sounds.mjs runs in a browser page: the web game's own cable car sounds
// (waterfront/cable-car/audio.js), bundled as window.FogCityCableSounds.
export { createCableAudio } from '../../waterfront/cable-car/audio.js';
export { EARSHOT, earshotGain } from '../../waterfront/cable-car/audio-rules.mjs';
// (and the game's sound bank, whose decoding a capture waits for)
export { soundBank } from '../../waterfront/sound-bank.mjs';
