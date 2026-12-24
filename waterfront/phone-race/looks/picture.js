// The one 512 px picture that all the looks share: asphalt grain (red), stains (green), distance to a crack (blue).
import * as T from 'three';
import pictureUrl from './road.webp?url';

let shared = null;
export const PICTURE_BYTES = 512 * 512 * 4 * 4 / 3;
export function loadPicture() {
  return shared ??= new T.TextureLoader().loadAsync(pictureUrl).then((map) => Object.assign(map, { wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, anisotropy: 8, colorSpace: T.NoColorSpace, format: T.RGBAFormat }));
}
