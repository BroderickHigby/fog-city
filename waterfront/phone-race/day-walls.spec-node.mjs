import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLib } from 'three';
import { createSharedMaterials } from '../../src/render/materials.ts';
import { dayWalls } from './day-walls.js';

test('the wall shader by day changes only the text it knows', () => {
  const shared = createSharedMaterials(), shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
  shared.buildingFlat.onBeforeCompile(shader, null);
  // The rooms' pictures come with loadWindowAtlas, which needs a browser: its lines stand in here.
  const at = shader.fragmentShader.indexOf('    vec2 paneEdge = min( roomUv, 1.0 - roomUv );');
  assert.ok(at > 0);
  const text = shader.fragmentShader.slice(0, at) + `      vec3 fcMeanNight = textureLod( fcWindowNight, vec2( 0.0 ), 0.0 ).rgb;
        fcAtlasNight = mix( fcMeanNight, textureGrad( fcWindowNight, fcUvA, fcGx, fcGy ).rgb, fcAtlasMix );
` + shader.fragmentShader.slice(at), day = dayWalls(text);
  for (const name of ['texture( fcRoomDay', 'textureGrad( fcRoomDay', 'textureGrad( fcRoomNight', 'textureLod( fcWindowNight', 'textureGrad( fcWindowNight']) assert.ok(!day.includes(name), name);
  assert.ok(day.includes('fcPixelM < 0.06 ? textureGrad( fcKitDetail'));
  const opened = (t) => t.split('{').length - t.split('}').length;
  assert.equal(opened(day), opened(text));
  assert.equal(day.split('#if').length - day.split('#endif').length, text.split('#if').length - text.split('#endif').length);
  assert.throws(() => dayWalls('void main() {}'), /has changed/);
});
