// What capture-finish-sounds.mjs runs in a browser page: the web game's own cue player for the end of
// a race (waterfront/street-events/sound.js createSound over loop-sounds/voices.js) and the three
// scores finish/look.mjs writes for it, bundled as window.FogCityFinishSounds.
export { createSound } from '../../waterfront/street-events/sound.js';
export { TRIUMPH, PODIUM, HOME } from '../../waterfront/finish/look.mjs';
