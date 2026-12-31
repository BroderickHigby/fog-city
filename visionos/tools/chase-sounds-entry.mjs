// What capture-chase-sounds.mjs runs in a browser page: the web game's own cue player for the street
// (waterfront/street-events/sound.js createSound over loop-sounds/voices.js) and the three cues of a chase
// missions/chase/sounds.mjs writes for it (the horn before a ram, the tyres, the bump), bundled as
// window.FogCityChaseSounds.
export { createSound } from '../../waterfront/street-events/sound.js';
export { HONK, SCREECH, BUMP } from '../../waterfront/missions/chase/sounds.mjs';
