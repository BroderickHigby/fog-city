import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import { lightOf } from '../phone-race/looks/reflection.mjs';
import { lightOfPicture, streetReflection } from './street-mirror.mjs';

/** A renderer that remembers what it was asked to draw, and where. */
function fakeRenderer() {
  const drawn = []; let target = 'the screen';
  return { drawn, getRenderTarget: () => target, setRenderTarget: (t) => { target = t; }, render: (mesh) => drawn.push({ target, material: mesh.material, steps: mesh.material.uniforms.steps.value }) };
}

test('the picture becomes half floats of light in one draw, and the renderer gets its old target back', () => {
  const renderer = fakeRenderer(), picture = { width: 512, height: 256 }, light = lightOfPicture(renderer, picture);
  assert.deepEqual([light.width, light.height, light.texture.type, light.texture.minFilter, light.texture.magFilter, light.texture.colorSpace, light.depthBuffer],
    [512, 256, T.HalfFloatType, T.LinearFilter, T.LinearFilter, T.LinearSRGBColorSpace, false], 'as three gives an .hdr file to its PMREM');
  assert.equal(renderer.drawn.length, 1); assert.equal(renderer.drawn[0].target, light); assert.equal(renderer.getRenderTarget(), 'the screen');
  const { steps, material } = renderer.drawn[0];
  assert.equal(steps.image, picture); assert.deepEqual([steps.flipY, steps.generateMipmaps, steps.colorSpace, material.toneMapped], [false, false, T.NoColorSpace, false], 'the bytes as they are');
});

test('the shader gives each byte the light that the picture was made for, the first row at the top', () => {
  const renderer = fakeRenderer(); lightOfPicture(renderer, { width: 512, height: 256 });
  const shader = renderer.drawn[0].material.fragmentShader, [, low, range, less] = shader.match(/exp2\( (-?[\d.]+) \+ ([\d.]+) \* part \) - ([\d.]+),/).map(Number);
  for (let byte = 0; byte < 256; byte++) assert.ok(Math.abs(2 ** (low + range * byte / 255) - less - lightOf(byte)) <= 1e-9 * (1 + lightOf(byte)), `byte ${byte}`);
  assert.match(shader, /255 - int\( gl_FragCoord\.y \)/);
});

test('the car mirrors the small copy of the street, a third of the .hdr file, and no answer is an error', async () => {
  const size = (file) => fs.statSync(new URL(file, import.meta.url)).size;
  assert.match(fs.readFileSync(new URL('../vehicle.js', import.meta.url), 'utf8'), /phone-race\/looks\/reflection\.webp\?url/);
  assert.ok(size('../phone-race/looks/reflection.webp') < .36 * size('../assets/urban_street_01_512.hdr'));
  const fetch = globalThis.fetch; globalThis.fetch = async () => new Response('', { status: 503 });
  try { await assert.rejects(streetReflection(fakeRenderer(), 'http://127.0.0.1/reflection.webp'), /503/); } finally { globalThis.fetch = fetch; }
});
