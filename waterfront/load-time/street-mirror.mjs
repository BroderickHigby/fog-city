// The street that car paint, glass and chrome mirror, from a picture of a third of the .hdr file's size: the small race's
// (phone-race/looks/reflection.mjs; scripts/assets/phone-reflection.py makes it). Each byte of it is a step of light, equal
// for the eye, from nothing to 92 times white paper.
//
// The graphics chip makes light of the steps. The page could read them back from a canvas, but a browser that hides its
// visitor gives other bytes there (a little noise in Brave and in Safari's private windows, pure noise in Firefox with
// resistFingerprinting), and the car would glow.
import * as T from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { HIGH, LOW } from '../phone-race/looks/reflection.mjs';

/** The panorama as light, in half floats, its first row at the top, as three's HDRLoader gives it. `picture`: an ImageBitmap. The caller disposes the render target. */
export function lightOfPicture(renderer, picture) {
  const { width, height } = picture;
  const steps = Object.assign(new T.Texture(picture), {
    flipY: false, generateMipmaps: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter, needsUpdate: true,
  });
  const material = new T.ShaderMaterial({
    uniforms: { steps: { value: steps } }, blending: T.NoBlending, depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader: `uniform sampler2D steps;
void main() {
	vec3 part = texelFetch( steps, ivec2( int( gl_FragCoord.x ), ${height - 1} - int( gl_FragCoord.y ) ), 0 ).rgb;
	gl_FragColor = vec4( exp2( ${LOW.toFixed(4)} + ${(HIGH - LOW).toFixed(4)} * part ) - ${2 ** LOW}, 1.0 );
}`,
  });
  const light = new T.WebGLRenderTarget(width, height, { type: T.HalfFloatType, colorSpace: T.LinearSRGBColorSpace, depthBuffer: false });
  const quad = new FullScreenQuad(material), before = renderer.getRenderTarget();
  renderer.setRenderTarget(light);
  quad.render(renderer);
  renderer.setRenderTarget(before);
  quad.dispose(); material.dispose(); steps.dispose();
  return light;
}

/** What the car mirrors, blurred for every roughness (three's PMREM): a render target, its texture is the environment. */
export async function streetReflection(renderer, url) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${answer.status} ${url}`);
  const file = await answer.blob();
  const blurred = async (env) => {
    const picture = await createImageBitmap(file, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const light = lightOfPicture(renderer, picture), generator = new T.PMREMGenerator(renderer);
    picture.close();
    env = generator.fromEquirectangular(light.texture, env);
    light.dispose(); generator.dispose();
    return env;
  };
  const env = await blurred(null);
  // (WebGL loses this light with its context. The same texture takes it again, so every car and window keeps its material.)
  renderer.domElement.addEventListener('webglcontextrestored', () => { blurred(env).catch(() => {}); });
  return env;
}
