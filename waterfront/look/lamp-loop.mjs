// The lamps as a loop.
//
// three.js writes its loop over the spotlights out, once for each lamp. The game always has eight (air-perf/light-balance.js:
// head beams and tail lights), so every lit graphics program carried the arithmetic of a whole lamp nine times, the sun's
// included, and the browser of a first visit makes each of some 250 programs for the graphics chip out of that text, one after
// the other. By day every one of those lamps is dark.
//
// Here the loop stays a loop: the text holds one lamp, and a pixel outside of a lamp's cone goes on to the next one without its
// arithmetic. (three's loop is written out because a lamp may cast a shadow or show a picture, and these want a number
// that is known beforehand. None of the game's lamps does. If one does, three's own text stands.) Same light, to the bit.
import { ShaderChunk } from 'three';

const FROM = '#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )';

/** three's text for the lights of a pixel with the lamps as a loop, or null when it is not the text that this file knows. */
export function lampLoop(text) {
  if (text.split(FROM).length !== 2 || text.includes('int lamp') || !text.includes('getSpotLightInfo( spotLight, geometryPosition, directLight );')) return null;
  return text.replace(FROM, () => `#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct ) && ( NUM_SPOT_LIGHT_SHADOWS == 0 ) && ( NUM_SPOT_LIGHT_MAPS == 0 )

	for ( int lamp = 0; lamp < NUM_SPOT_LIGHTS; lamp ++ ) {

		getSpotLightInfo( spotLights[ lamp ], geometryPosition, directLight );
		if ( directLight.visible ) RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );

	}

#elif ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )`);
}

/** Change three's text, before the first program is made. Returns whether it did. */
export function installLampLoop(chunks = ShaderChunk) {
  const text = lampLoop(chunks.lights_fragment_begin);
  if (text) chunks.lights_fragment_begin = text;
  return text !== null;
}
