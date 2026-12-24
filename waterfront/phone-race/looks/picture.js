// The one 512 px picture that all the looks share: asphalt grain (red), stains (green), distance to a crack (blue).
import * as T from 'three';
import pictureUrl from './road.webp?url';

let shared = null;
export const PICTURE_BYTES = 512 * 512 * 4 * 4 / 3;
export function loadPicture() {
  return shared ??= new T.TextureLoader().loadAsync(pictureUrl).then((map) => Object.assign(map, { wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, anisotropy: 8, colorSpace: T.NoColorSpace, format: T.RGBAFormat }));
}

/**
 * Reads the shared picture without the filter for flat angles (that one takes up to eight samples a read, and the road and the
 * walks are nearly all of a driver's view). `at`: metres; the level lies between the short and the long side of a pixel, which
 * is enough for grain and stains. plain() may stand inside an if. Lines and joints do not come from the picture.
 */
export const PLAIN_READ = /* glsl */ `
float plainLevel( vec2 at ) { vec2 a = dFdx( at ), b = dFdy( at ); float p = dot( a, a ), q = dot( b, b ); return 9.25 + .25 * log2( max( p * q, 1e-12 ) ); }
vec3 plain( sampler2D map, vec2 at, float scale, float level ) { return textureLod( map, at * scale, level + log2( scale ) ).rgb; }
// slow light and dark over some 80 m, about .5, without a read
float slow( vec2 at ) { return .5 + .17 * sin( at.x * .083 + 2.1 * sin( at.y * .047 ) ) + .13 * sin( at.y * .121 - at.x * .037 ); }`;
