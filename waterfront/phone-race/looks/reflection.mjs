// The street that car paint and glass mirror, from a small picture (scripts/assets/phone-reflection.py): each byte is a step
// of equal size for the eye, from 0 to 92 times the light of white paper.
import * as T from 'three';

/** The light is 2 to the power of LOW + (HIGH - LOW) * byte / 255, less 2 to the power of LOW. */
export const LOW = -8, HIGH = 6.53;
export const lightOf = (byte) => 2 ** (LOW + (HIGH - LOW) * byte / 255) - 2 ** LOW;

/** The panorama as three's HDRLoader gives it: a texture of half floats, its first row at the top. `bytes`: red, green, blue and alpha of each point. */
export function panorama(bytes, width, height) {
  const steps = Uint16Array.from({ length: 256 }, (_, byte) => T.DataUtils.toHalfFloat(lightOf(byte))), one = T.DataUtils.toHalfFloat(1), light = new Uint16Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) light[i] = i % 4 === 3 ? one : steps[bytes[i]];
  const texture = new T.DataTexture(light, width, height, T.RGBAFormat, T.HalfFloatType);
  return Object.assign(texture, { colorSpace: T.LinearSRGBColorSpace, minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false, flipY: true, needsUpdate: true });
}

export async function loadReflection(url) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${answer.status} ${url}`);
  const bitmap = await createImageBitmap(await answer.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), { width, height } = bitmap;
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0); bitmap.close();
  return panorama(context.getImageData(0, 0, width, height).data, width, height);
}
