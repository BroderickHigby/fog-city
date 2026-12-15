import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';

const url = new URL('./coast-sand.webp', import.meta.url).href;
let texture;
export function beachSandTexture() {
  if (!texture) {
    texture = new T.TextureLoader().load(url);
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.anisotropy = roleAnisotropy('ground',8);
  }
  return texture;
}

// RG stores the scan's tangent-space slope, B its diffuse luminance.
export const sandShader = `
  uniform sampler2D beachGrain;
  vec3 beachSample(vec2 xz) {
    return texture2D(beachGrain, xz * .48).rgb;
  }
  float beachTone(vec3 sampleValue) {
    return clamp(1.0 + (sampleValue.b-.455)*2.3, .53, 1.40);
  }
`;
