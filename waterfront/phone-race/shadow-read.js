// A cheaper look into the shadow. For every pixel near the car three reads the shadow's picture at five places of a small
// disk, which it turns another way at each pixel: five reads, ten sines and cosines. On an iPad from 2018 the shadows took
// 3.5 of a frame's 17 ms. Here: three reads at fixed places near the camera, where the edge of a shadow is seen large, and
// one read farther away. (Each read already blends the four nearest shadow pixels; the disk is one of them wide, 4.5 cm.)
import { ShaderChunk } from 'three';

const FROM = 'vec2 texelSize = vec2( 1.0 ) / shadowMapSize;', TO = ') * 0.2;';
const NEAR_M = 8; // up to here the edge is as soft as before; at twice this it is as sharp as one read makes it

/** Change three's text before the first program is made. Throws when three has another text (a test looks at it too). */
export function readShadowLess(chunks = ShaderChunk) {
  const text = chunks.shadowmap_pars_fragment, at = text.indexOf('float getShadow( sampler2DShadow shadowMap'), from = text.indexOf(FROM, at), to = text.indexOf(TO, from);
  if (at < 0 || from < 0 || to < 0 || to - from > 1400) throw new Error("three's shadow text is another one");
  chunks.shadowmap_pars_fragment = text.slice(0, from) + `
				float soft = 2. - 1. / ( ${NEAR_M.toFixed(1)} * gl_FragCoord.w ); // (1 / gl_FragCoord.w: metres from the camera)
				if ( soft > 0. ) {
					vec2 r = min( soft, 1. ) / shadowMapSize;
					shadow = ( texture( shadowMap, shadowCoord.xyz + vec3( .26 * r.x, .97 * r.y, 0. ) )
						+ texture( shadowMap, shadowCoord.xyz + vec3( .71 * r.x, - .71 * r.y, 0. ) )
						+ texture( shadowMap, shadowCoord.xyz + vec3( - .97 * r.x, - .26 * r.y, 0. ) ) ) / 3.;
				} else shadow = texture( shadowMap, shadowCoord.xyz );` + text.slice(to + TO.length);
}
