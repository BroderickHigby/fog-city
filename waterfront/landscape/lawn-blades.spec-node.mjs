// Every park ground that paints the lawn blades: its shader patch runs, and it hands the picture over.
// (A name that is not in scope inside onBeforeCompile stops the game's frame loop, and no other test sees it.)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { lawnBlades } from './lawn-blades.js';
import { lawnMaterial } from '../panhandle/index.js';
import { createGround } from '../alamo-square/park.js';
import { createParkGroundMaterial } from '../ggp-ground/ground-material.js';
import { parkWalkMaterials } from '../ggp-ground/walk-material.js';

// The textures need a page; the patches do not look at them.
T.TextureLoader.prototype.load = () => new T.Texture();

const compile = (material) => {
  const { uniforms, vertexShader, fragmentShader } = T.ShaderLib.standard, shader = { uniforms: T.UniformsUtils.clone(uniforms), vertexShader, fragmentShader };
  material.onBeforeCompile(shader, null);
  return shader;
};

test('each park ground compiles with the painted blades', () => {
  const grounds = {
    panhandle: () => lawnMaterial(new T.Texture(), new T.Texture()),
    'alamo square': () => createGround(() => 0, null).material,
    'golden gate park': () => createParkGroundMaterial(null),
    'golden gate park walks': () => parkWalkMaterials(null).walk,
    'panhandle walks': () => parkWalkMaterials(null).walkFree,
  };
  for (const [name, make] of Object.entries(grounds)) {
    const shader = compile(make());
    assert.equal(shader.uniforms.lawnBladesMap, lawnBlades(), `${name}: the shared picture`);
    assert.equal(shader.fragmentShader.match(/uniform sampler2D lawnBladesMap;/g)?.length, 1, name);
    assert.ok(/lawnBlades\(\s*(lawnXZ|parkXZ|xz)\s*\)/.test(shader.fragmentShader), `${name}: paints them`);
  }
});
